# Диаграммы архитектуры и процессов («Card Application Service»)

## 1. Диаграмма последовательности (Sequence Diagram)

Полный путь подачи заявки от клиента через Frontend и Backend в БД и внешний сервис скоринга, включая альтернативные сценарии (`alt`) при ошибке валидации и при отказе скоринга.

```mermaid
sequenceDiagram
    autonumber
    actor Client as Клиент
    participant FE as Сайт / Фронтенд
    participant BE as Бэкенд заявок
    participant DB as PostgreSQL
    participant Scoring as Внешний сервис скоринга
    participant CRM as CRM банка

    Client->>FE: Заполняет форму (состояние DRAFT) и нажимает «Отправить»
    FE->>FE: Клиентская проверка форматов и маски телефона

    FE->>BE: POST /api/v1/applications (JSON payload)
    BE->>BE: Серверная валидация полей

    alt Ошибка валидации данных
        BE-->>FE: 422 Unprocessable Entity (ошибки по полям)
        FE-->>Client: Отображает ошибки под полями формы
    else Данные валидны
        BE->>DB: SELECT активной заявки по phone / passport (SUBMITTED, CHECKING, APPROVED)
        alt Найден активный дубль
            BE-->>FE: 409 Conflict (активная заявка уже существует)
            FE-->>Client: Уведомление о наличии активной заявки
        else Дублей нет
            BE->>DB: INSERT INTO applications (status = 'SUBMITTED')
            BE->>DB: INSERT INTO application_status_history (NULL -> 'SUBMITTED')
            BE-->>FE: 201 Created (applicationId, status: 'SUBMITTED')
            FE-->>Client: Заявка принята, отображение статуса

            BE->>Scoring: Отправка данных клиента на проверку (requestId = applicationId)
            Scoring-->>BE: 202 Accepted (заявка принята в работу)
            BE->>DB: UPDATE applications SET status = 'CHECKING'
            BE->>DB: INSERT INTO application_status_history ('SUBMITTED' -> 'CHECKING')

            Note over Scoring: Асинхронная проверка паспорта и скоринг

            Scoring->>BE: POST /api/v1/applications/{applicationId}/decision (webhook)
            alt Решение: APPROVED
                BE->>DB: UPDATE applications SET status = 'APPROVED'
                BE->>DB: INSERT INTO application_status_history ('CHECKING' -> 'APPROVED')
                BE-->>Scoring: 200 OK

                BE->>CRM: Передача данных для эмиссии карты
                CRM-->>BE: Подтверждение выпуска карты
                BE->>DB: UPDATE applications SET status = 'ISSUED'
                BE->>DB: INSERT INTO application_status_history ('APPROVED' -> 'ISSUED')
            else Решение: REJECTED
                BE->>DB: UPDATE applications SET status = 'REJECTED', rejection_reason = reason
                BE->>DB: INSERT INTO application_status_history ('CHECKING' -> 'REJECTED')
                BE-->>Scoring: 200 OK
            end
        end
    end
```

---

## 2. Диаграмма бизнес-процесса (BPMN-стиль с дорожками)

```mermaid
flowchart LR
    subgraph ClientLane["Клиент и Фронтенд"]
        Start(["Начало: открытие формы"]) --> Fill["Заполнение анкеты (DRAFT)"]
        Fill --> ClientVal{"Клиентская<br/>валидация ок?"}
        ClientVal -- "Нет" --> ShowErrFE["Показ подсказок на форме"]
        ShowErrFE --> Fill
        ClientVal -- "Да" --> SendReq["Отправка POST /api/v1/applications"]
    end

    subgraph BackendLane["Бэкенд заявок и PostgreSQL"]
        SendReq --> ServerVal{"Серверная валидация<br/>и проверка дублей"}
        ServerVal -- "Ошибка (422 / 409)" --> ReturnErr["Возврат ошибки клиенту"]
        ServerVal -- "Успех" --> SaveSub["Сохранение в БД: SUBMITTED (201)"]
        SaveSub --> SendScoring["Отправка во внешний скоринг"]
        SendScoring --> UpdateCheck["Обновление статуса: CHECKING"]
        WaitDecision["Ожидание webhook решения"] --> CheckDecision{"Решение<br/>скоринга?"}
        CheckDecision -- "REJECTED" --> SaveRej["Обновление статуса: REJECTED"]
        CheckDecision -- "APPROVED" --> SaveApp["Обновление статуса: APPROVED"]
        SaveApp --> SendCRM["Передача заявки в CRM"]
    end

    subgraph ScoringLane["Внешний сервис скоринга"]
        SendScoring -.-> RunChecks["Проверка паспорта, стоп-листов и скоринг"]
        RunChecks -.->|"POST .../decision"| WaitDecision
    end

    subgraph CRMLane["CRM банка"]
        SendCRM --> IssueCard["Регистрация клиента и выпуск карты"]
        IssueCard --> UpdateIssued["Подтверждение выпуска: ISSUED"]
        UpdateIssued --> EndSuccess(["Конец: карта выпущена"])
    end

    SaveRej --> EndReject(["Конец: отказ по заявке"])
```

---

## 3. ER-диаграмма базы данных (`erDiagram`)

```mermaid
erDiagram
    APPLICATIONS ||--o{ APPLICATION_STATUS_HISTORY : "имеет историю смен"

    APPLICATIONS {
        uuid id PK "Первичный ключ (UUID v4)"
        varchar full_name "ФИО клиента (до 150 симв.)"
        varchar phone "Телефон в формате +7XXXXXXXXXX"
        varchar email "Email клиента"
        date birth_date "Дата рождения"
        char passport_series "Серия паспорта РФ (4 цифры)"
        char passport_number "Номер паспорта РФ (6 цифр)"
        boolean pdn_consent "Согласие на обработку ПДн"
        varchar status "Текущий статус заявки"
        text rejection_reason "Причина отказа (nullable)"
        timestamptz created_at "Дата и время создания"
        timestamptz updated_at "Дата и время обновления"
    }

    APPLICATION_STATUS_HISTORY {
        bigserial id PK "Первичный ключ записи истории"
        uuid application_id FK "Ссылка на applications.id"
        varchar previous_status "Предыдущий статус (nullable)"
        varchar new_status "Новый статус заявки"
        varchar changed_by "Инициатор изменения"
        text comment "Комментарий / причина перехода"
        timestamptz changed_at "Время смены статуса"
    }
```
