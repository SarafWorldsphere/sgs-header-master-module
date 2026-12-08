
from sqlalchemy import text
from sqlalchemy.orm import Session


def get_teacher_performance_activity(
    db: Session,
    tenant_id: str,
    start_date=None,
    end_date=None,
    class_id=None,
    teacher_id=None,
    all_time: bool = False,
):
    # All Time: get the first available teaching date
    if all_time:
        start_date = db.execute(
            text("""
                SELECT MIN(log_date)
                FROM public.teaching_log
                WHERE tenant_id = CAST(:tenant_id AS uuid)
                  AND (
                      CAST(:class_id AS INTEGER) IS NULL
                      OR class_id = :class_id
                  )
                  AND (
                      CAST(:teacher_id AS TEXT) IS NULL
                      OR teacher_id::text = CAST(:teacher_id AS TEXT)
                  )
            """),
            {
                "tenant_id": tenant_id,
                "class_id": class_id,
                "teacher_id": teacher_id,
            },
        ).scalar()

        if start_date is None:
            start_date = end_date

    params = {
        "tenant_id": tenant_id,
        "start_date": start_date,
        "end_date": end_date,
        "class_id": class_id,
        "teacher_id": teacher_id,
    }

    filters = """
        tenant_id = CAST(:tenant_id AS uuid)
        AND log_date >= :start_date
        AND log_date < (:end_date + INTERVAL '1 day')
        AND (
            CAST(:class_id AS INTEGER) IS NULL
            OR class_id = :class_id
        )
        AND (
            CAST(:teacher_id AS TEXT) IS NULL
            OR teacher_id::text = CAST(:teacher_id AS TEXT)
        )
    """

    # Summary
    summary = db.execute(
        text(f"""
            SELECT
                COUNT(*) AS total_periods,
                COUNT(*) FILTER (
                    WHERE LOWER(status) = 'taught'
                ) AS taught_periods
            FROM public.teaching_log
            WHERE {filters}
        """),
        params,
    ).mappings().one()

    # Status breakdown
    status_rows = db.execute(
        text(f"""
            SELECT
                LOWER(status) AS status,
                COUNT(*) AS period_count
            FROM public.teaching_log
            WHERE {filters}
            GROUP BY LOWER(status)
            ORDER BY LOWER(status)
        """),
        params,
    ).mappings().all()

    # Monthly trend
    monthly_rows = db.execute(
        text(f"""
            SELECT
                TO_CHAR(
                    DATE_TRUNC('month', log_date),
                    'YYYY-MM'
                ) AS month,
                COUNT(*) AS total_periods,
                COUNT(*) FILTER (
                    WHERE LOWER(status) = 'taught'
                ) AS taught_periods
            FROM public.teaching_log
            WHERE {filters}
            GROUP BY DATE_TRUNC('month', log_date)
            ORDER BY DATE_TRUNC('month', log_date)
        """),
        params,
    ).mappings().all()

    # Daily activity
    daily_rows = db.execute(
        text("""
            SELECT
                tl.log_id,
                tl.log_date,
                tl.period_no,
                tl.status,
                tl.remarks,
                tl.class_id,
                tl.subject_id,
                tl.teacher_id,
                tm.full_name AS teacher_name,
                cm.class_name,
                sm.subject_name,

                -- How far through the syllabus this class and subject was on
                -- the day of this period.
                --
                -- "Partly" on its own tells a headmaster a period was not
                -- finished but not how much was covered. The teacher already
                -- ticks the sub-topics in Daily Marking; this counts them.
                --
                -- Counted up to and including this row's date, not overall, so
                -- reading down the list shows progress rather than repeating
                -- today's figure against every past period.
                --
                -- Activities are excluded: running one is not progress through
                -- the syllabus. This is the same rule the faculty screen uses,
                -- so the two show the same number for the latest period.
                --
                -- NULL, not 0, when the class has no lesson plan items at all:
                -- "not set up" and "nothing covered" are different answers, and
                -- every plan saved before the items release has none.
                -- Both counts are DISTINCT on item_id. The join multiplies
                -- rows: an item ticked in three different periods has three
                -- log rows, and counting those would push the figure over
                -- 100%.
                (
                    SELECT CASE
                        WHEN COUNT(DISTINCT i.item_id) = 0 THEN NULL
                        ELSE ROUND(
                            COUNT(DISTINCT d.item_id) * 100.0
                            / COUNT(DISTINCT i.item_id)
                        )::INT
                    END
                    FROM public.lesson_plan_items i
                    LEFT JOIN public.daily_marking_item_logs d
                           ON d.tenant_id = i.tenant_id
                          AND d.item_id   = i.item_id
                          AND d.is_completed
                          AND d.log_date <= tl.log_date::date
                    WHERE i.tenant_id   = tl.tenant_id
                      AND i.class_id    = tl.class_id
                      AND i.subject_id  = tl.subject_id
                      AND i.item_type   = 'subtopic'
                ) AS syllabus_percent

            FROM public.teaching_log tl

            LEFT JOIN public.teacher_master tm
                ON tm.tenant_id = tl.tenant_id
                AND tm.teacher_id::text = tl.teacher_id::text

            LEFT JOIN public.class_master cm
                ON cm.tenant_id = tl.tenant_id
                AND cm.class_id = tl.class_id

            LEFT JOIN public.subject_master sm
                ON sm.tenant_id = tl.tenant_id
                AND sm.class_id = tl.class_id
                AND sm.subject_id = tl.subject_id

            WHERE tl.tenant_id = CAST(:tenant_id AS uuid)
              AND tl.log_date >= :start_date
              AND tl.log_date < (:end_date + INTERVAL '1 day')
              AND (
                  CAST(:class_id AS INTEGER) IS NULL
                  OR tl.class_id = :class_id
              )
              AND (
                  CAST(:teacher_id AS TEXT) IS NULL
                  OR tl.teacher_id::text = CAST(:teacher_id AS TEXT)
              )

            ORDER BY tl.log_date DESC, tl.period_no
        """),
        params,
    ).mappings().all()

    return {
        "success": True,
        "filters": {
            "start_date": str(start_date) if start_date else None,
            "end_date": str(end_date) if end_date else None,
            "class_id": class_id,
            "teacher_id": teacher_id,
            "all_time": all_time,
        },
        "summary": dict(summary),
        "status_breakdown": [
            dict(row) for row in status_rows
        ],
        "monthly_trend": [
            dict(row) for row in monthly_rows
        ],
        "daily_activity": [
            dict(row) for row in daily_rows
        ],
    }
