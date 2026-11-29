from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.database import get_db
from saraswati_tenant.context import current_school

router = APIRouter()

# ================= OPTIMIZED QUERY =================
DASHBOARD_QUERY = """
WITH
summary AS (
    SELECT
        (
            SELECT COUNT(*)
            FROM student_master s
            WHERE s.tenant_id = :tenant_id
        ) AS total_students,
        (
            SELECT COUNT(*)
            FROM teacher_master t
            WHERE t.tenant_id = :tenant_id
        ) AS total_teachers,
        (
            SELECT COUNT(*)
            FROM class_master c
            WHERE c.tenant_id = :tenant_id
              AND c.record_status = 'Active'
        ) AS total_classes,
        (
            SELECT ROUND(AVG(m.marks_obtained), 2)
            FROM student_marks m
            WHERE m.tenant_id = :tenant_id
              AND m.record_status = 'Active'
              AND m.marks_obtained IS NOT NULL
              AND m.max_marks IS NOT NULL
              AND m.max_marks > 0
        ) AS average_marks,
        (SELECT ROUND(
            (
                COUNT(*) FILTER (
                    WHERE (m.marks_obtained::numeric / NULLIF(m.max_marks, 0)) * 100 >= 35
                )::numeric / NULLIF(COUNT(*), 0)
            ) * 100,
            2
        )
         FROM student_marks m
         WHERE m.tenant_id = :tenant_id
           AND m.record_status = 'Active'
           AND m.marks_obtained IS NOT NULL
           AND m.max_marks IS NOT NULL
           AND m.max_marks > 0) AS pass_percentage
),
performance AS (
    SELECT COALESCE(json_agg(t), '[]'::json) AS data
    FROM (
        SELECT
            c.class_name,
            c.section_name,
            ROUND(
                AVG((m.marks_obtained::numeric / NULLIF(m.max_marks, 0)) * 100),
                2
            ) AS percentage,
            ROUND(
                (
                    COUNT(*) FILTER (
                        WHERE (m.marks_obtained::numeric / NULLIF(m.max_marks, 0)) * 100 >= 35
                    )::numeric / NULLIF(COUNT(*), 0)
                ) * 100,
                2
            ) AS pass_percentage,
            ROUND(
                (
                    COUNT(*) FILTER (
                        WHERE (m.marks_obtained::numeric / NULLIF(m.max_marks, 0)) * 100 < 35
                    )::numeric / NULLIF(COUNT(*), 0)
                ) * 100,
                2
            ) AS fail_percentage
        FROM student_marks m
        JOIN student_master s
          ON m.tenant_id = s.tenant_id
         AND m.student_id = s.student_id
        JOIN class_master c
          ON s.tenant_id = c.tenant_id
         AND s.class_id = c.class_id
        WHERE m.tenant_id = :tenant_id
          AND s.tenant_id = :tenant_id
          AND c.tenant_id = :tenant_id
          AND m.record_status = 'Active'
          AND s.record_status = 'Active'
          AND c.record_status = 'Active'
          AND m.marks_obtained IS NOT NULL
          AND m.max_marks IS NOT NULL
          AND m.max_marks > 0
        GROUP BY c.class_name, c.section_name
        ORDER BY c.class_name, c.section_name
    ) t
),
pass_fail AS (
    SELECT
        COUNT(*) FILTER (
            WHERE (m.marks_obtained::numeric / NULLIF(m.max_marks, 0)) * 100 >= 35
        ) AS pass_count,
        COUNT(*) FILTER (
            WHERE (m.marks_obtained::numeric / NULLIF(m.max_marks, 0)) * 100 < 35
        ) AS fail_count
    FROM student_marks m
    WHERE m.tenant_id = :tenant_id
      AND m.record_status = 'Active'
      AND m.marks_obtained IS NOT NULL
      AND m.max_marks IS NOT NULL
      AND m.max_marks > 0
),

notifications AS (
    SELECT COUNT(*) AS unread_count
    FROM notice_board n
    WHERE n.tenant_id = :tenant_id
      AND n.is_read = FALSE
)

SELECT
    (SELECT row_to_json(summary) FROM summary) AS summary,
    (SELECT data FROM performance) AS performance,
    (SELECT row_to_json(pass_fail) FROM pass_fail) AS pass_fail,
    '{}'::json AS headmaster,
    (SELECT unread_count FROM notifications) AS unread_count;
"""

# ================= API =================
@router.get("/")
def dashboard_core(db: Session = Depends(get_db)):
    tenant_id = current_school().tenant_id

    result = db.execute(
        text(DASHBOARD_QUERY),
        {"tenant_id": tenant_id},
    ).mappings().fetchone()

    if not result:
        return {
            "summary": {},
            "performance": [],
            "pass_fail": [{"name": "Pass", "value": 0}, {"name": "Fail", "value": 0}],
            "headmaster": {},
            "unread_count": 0
        }

    row = dict(result)

    pass_fail = row.get("pass_fail") or {}

    return {
        "summary": row.get("summary") or {},
        "performance": row.get("performance") or [],
        "pass_fail": [
            {"name": "Pass", "value": pass_fail.get("pass_count", 0)},
            {"name": "Fail", "value": pass_fail.get("fail_count", 0)}
        ],
        "headmaster": row.get("headmaster") or {},
        "unread_count": row.get("unread_count") or 0
    }