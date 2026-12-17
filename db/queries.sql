-- Практические SQL-запросы для анализа и мониторинга «Card Application Service» (PostgreSQL)

-- 1. Выборка активных заявок по конкретному статусу (например, CHECKING)
SELECT
    id AS application_id,
    full_name,
    phone,
    status,
    created_at,
    updated_at
FROM applications
WHERE status = 'CHECKING'
ORDER BY updated_at ASC;


-- 2. Подсчёт распределения и конверсии заявок по статусам через GROUP BY
SELECT
    status,
    COUNT(*) AS applications_count,
    ROUND(COUNT(*) * 100.0 / NULLIF(SUM(COUNT(*)) OVER (), 0), 2) AS share_percent
FROM applications
GROUP BY status
ORDER BY applications_count DESC;


-- 3. Получение полной истории смены статусов для заявок (JOIN)
SELECT
    a.id AS application_id,
    a.full_name,
    a.phone,
    a.status AS current_status,
    h.previous_status,
    h.new_status,
    h.changed_by,
    h.comment,
    h.changed_at
FROM applications a
INNER JOIN application_status_history h
    ON h.application_id = a.id
ORDER BY a.created_at DESC, h.changed_at ASC;


-- 4. Поиск «зависших» заявок в статусе CHECKING старше 15 минут (инцидент-мониторинг)
SELECT
    id AS application_id,
    full_name,
    phone,
    updated_at AS checking_started_at,
    NOW() - updated_at AS stuck_duration
FROM applications
WHERE status = 'CHECKING'
  AND updated_at < NOW() - INTERVAL '15 minutes'
ORDER BY updated_at ASC;


-- 5. Расчёт среднего времени прохождения заявки от SUBMITTED до финального решения (APPROVED / REJECTED)
SELECT
    COUNT(*) AS completed_count,
    ROUND(AVG(EXTRACT(EPOCH FROM (h_end.changed_at - h_start.changed_at)))::numeric, 2) AS avg_processing_seconds
FROM application_status_history h_start
INNER JOIN application_status_history h_end
    ON h_end.application_id = h_start.application_id
WHERE h_start.new_status = 'SUBMITTED'
  AND h_end.new_status IN ('APPROVED', 'REJECTED');
