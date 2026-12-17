-- DDL-скрипт базы данных для сервиса «Card Application Service» (PostgreSQL 14+)
-- В PostgreSQL 13+ функция gen_random_uuid() встроена в ядро, расширение pgcrypto не требуется

-- Основная таблица заявок на дебетовую карту
CREATE TABLE applications (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name         VARCHAR(150) NOT NULL,
    phone             VARCHAR(12)  NOT NULL,
    email             VARCHAR(254) NOT NULL,
    birth_date        DATE         NOT NULL,
    passport_series   CHAR(4)      NOT NULL,
    passport_number   CHAR(6)      NOT NULL,
    pdn_consent       BOOLEAN      NOT NULL,
    status            VARCHAR(20)  NOT NULL,
    rejection_reason  TEXT,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_applications_status CHECK (
        status IN ('DRAFT', 'SUBMITTED', 'CHECKING', 'APPROVED', 'REJECTED', 'ISSUED')
    ),
    CONSTRAINT chk_applications_phone CHECK (
        phone ~ '^\+7[0-9]{10}$'
    ),
    CONSTRAINT chk_applications_passport_series CHECK (
        passport_series ~ '^[0-9]{4}$'
    ),
    CONSTRAINT chk_applications_passport_number CHECK (
        passport_number ~ '^[0-9]{6}$'
    ),
    CONSTRAINT chk_applications_pdn_consent CHECK (
        pdn_consent = TRUE
    ),
    -- Точная проверка возраста (18–100 лет) выполняется на уровне бэкенда;
    -- в БД храним только статическую границу без привязки к CURRENT_DATE
    CONSTRAINT chk_applications_birth_date CHECK (
        birth_date >= DATE '1900-01-01'
    )
);

-- Индексы для поиска и мониторинга заявок
CREATE INDEX idx_applications_status_updated_at
    ON applications (status, updated_at);

CREATE INDEX idx_applications_created_at
    ON applications (created_at DESC);

-- Частичные уникальные индексы для защиты от дублей активных заявок
CREATE UNIQUE INDEX uq_applications_active_phone
    ON applications (phone)
    WHERE status IN ('SUBMITTED', 'CHECKING', 'APPROVED');

CREATE UNIQUE INDEX uq_applications_active_passport
    ON applications (passport_series, passport_number)
    WHERE status IN ('SUBMITTED', 'CHECKING', 'APPROVED');


-- Таблица истории смены статусов (аудит-лог переходов)
CREATE TABLE application_status_history (
    id               BIGSERIAL    PRIMARY KEY,
    application_id   UUID         NOT NULL REFERENCES applications (id) ON DELETE CASCADE,
    previous_status  VARCHAR(20),
    new_status       VARCHAR(20)  NOT NULL,
    changed_by       VARCHAR(50)  NOT NULL,
    comment          TEXT,
    changed_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_history_previous_status CHECK (
        previous_status IS NULL
        OR previous_status IN ('DRAFT', 'SUBMITTED', 'CHECKING', 'APPROVED', 'REJECTED', 'ISSUED')
    ),
    CONSTRAINT chk_history_new_status CHECK (
        new_status IN ('DRAFT', 'SUBMITTED', 'CHECKING', 'APPROVED', 'REJECTED', 'ISSUED')
    ),
    CONSTRAINT chk_history_changed_by CHECK (
        changed_by IN ('CLIENT', 'BACKEND', 'SCORING_WEBHOOK', 'CRM_SYNC')
    )
);

CREATE INDEX idx_status_history_application_id_changed_at
    ON application_status_history (application_id, changed_at ASC);
