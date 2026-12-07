
import logging
from time import perf_counter

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.auth import require_headmaster
from app.database import get_db

router = APIRouter()
logger = logging.getLogger(__name__)


# =====================================================
# OPTIMIZED DASHBOARD QUERY
# =====================================================

DASHBOARD_QUERY = """
WITH
valid_results AS (
    SELECT
        a.assessment_date,
        a.assessment_type::text AS assessment_type,
        a.section AS assessment_section,
        r.student_id,
        r.marks_obtained::numeric AS marks_obtained,
        a.max_marks::numeric AS max_marks
    FROM public.sgs_assessments a
    JOIN public.sgs_assessment_results r
      ON r.assessment_id = a.assessment_id
    WHERE a.record_status = 'Active'
      AND r.record_status = 'Active'
      AND COALESCE(r.is_absent, FALSE) = FALSE
      AND r.marks_obtained IS NOT NULL
      AND a.max_marks IS NOT NULL
      AND a.max_marks > 0
),
assessment_stats AS (
    SELECT
        COUNT(*) AS total_count,
        COUNT(*) FILTER (
            WHERE marks_obtained >= max_marks * 0.35
        ) AS pass_count,
        COUNT(*) FILTER (
            WHERE marks_obtained < max_marks * 0.35
        ) AS fail_count,
        ROUND(AVG(marks_obtained), 2) AS average_marks
    FROM valid_results
),
summary AS (
    SELECT
        (
            SELECT COUNT(*)
            FROM sgs_student_master
            WHERE full_name IS NOT NULL
              AND full_name != ''
        ) AS total_students,

        (
            SELECT COUNT(*)
            FROM sgs_student_master
            WHERE LOWER(BTRIM(COALESCE(record_status, ''))) = 'active'
              AND full_name IS NOT NULL
              AND full_name != ''
        ) AS active_students,

        (
            SELECT COUNT(*)
            FROM sgs_student_master
            WHERE LOWER(BTRIM(COALESCE(record_status, ''))) <> 'active'
              AND full_name IS NOT NULL
              AND full_name != ''
        ) AS inactive_students,

        (
            SELECT COUNT(*)
            FROM sgs_teacher_master
            WHERE full_name IS NOT NULL
              AND full_name != ''
        ) AS total_teachers,

        (
            SELECT COUNT(*)
            FROM sgs_teacher_master
            WHERE is_active IS TRUE
              AND LOWER(BTRIM(COALESCE(record_status, 'Active'))) = 'active'
              AND full_name IS NOT NULL
              AND full_name != ''
        ) AS active_teachers,

        (
            SELECT COUNT(*)
            FROM sgs_teacher_master
            WHERE NOT (is_active IS TRUE
              AND LOWER(BTRIM(COALESCE(record_status, 'Active'))) = 'active')
              AND full_name IS NOT NULL
              AND full_name != ''
        ) AS inactive_teachers,

        (
            SELECT COUNT(DISTINCT class_id)
            FROM public.sgs_class_master
            WHERE record_status = 'Active'
              AND class_id IS NOT NULL
              AND NULLIF(TRIM(class_name), '') IS NOT NULL
        ) AS total_classes,
        (
            SELECT average_marks
            FROM assessment_stats
        ) AS average_marks,
        (
            SELECT ROUND(
                pass_count::numeric
                / NULLIF(total_count, 0) * 100,
                2
            )
            FROM assessment_stats
        ) AS pass_percentage
),
performance_rows AS (
    SELECT
        COALESCE(class_scope.class_name, 'Unknown') AS class_name,
        COALESCE(
            NULLIF(TRIM(s.section), ''),
            class_scope.section_name,
            NULLIF(TRIM(v.assessment_section), ''),
            'No Section'
        ) AS section_name,
        ROUND(
            AVG(v.marks_obtained / NULLIF(v.max_marks, 0) * 100),
            2
        ) AS percentage
    FROM valid_results v
    JOIN public.sgs_student_master s
      ON s.student_id = v.student_id
    LEFT JOIN LATERAL (
        SELECT
            MIN(NULLIF(TRIM(cm.class_name), '')) AS class_name,
            CASE
                WHEN NULLIF(TRIM(s.section), '') IS NOT NULL THEN
                    MIN(NULLIF(TRIM(cm.section_name), '')) FILTER (
                        WHERE LOWER(TRIM(cm.section_name)) =
                              LOWER(TRIM(s.section))
                    )
                WHEN COUNT(DISTINCT NULLIF(TRIM(cm.section_name), '')) = 1 THEN
                    MIN(NULLIF(TRIM(cm.section_name), ''))
                ELSE NULL
            END AS section_name
        FROM public.sgs_class_master cm
        WHERE cm.class_id = s.class_id
          AND cm.record_status = 'Active'
    ) class_scope ON TRUE
    WHERE s.record_status = 'Active'
    GROUP BY 1, 2
),
performance AS (
    SELECT
        COALESCE(
            json_agg(
                p ORDER BY p.class_name, p.section_name
            ),
            '[]'::json
        ) AS data

    FROM performance_rows p
),
pass_fail AS (
    SELECT
        ROUND(
            pass_count::numeric / NULLIF(total_count, 0) * 100,
            2
        ) AS pass_percentage,
        ROUND(
            fail_count::numeric / NULLIF(total_count, 0) * 100,
            2
        ) AS fail_percentage
    FROM assessment_stats
),
headmaster AS (
    SELECT
        COALESCE(
            json_build_object(
                'full_name', u.full_name,
                'role_name', r.role_name
            ),
            '{}'::json
        ) AS data

    FROM sgs_users_masters u

    JOIN sgs_role_response r
        ON r.role_id = u.role_id

    WHERE LOWER(BTRIM(r.role_name)) = 'headmaster'
      AND u.is_active = TRUE
      AND LOWER(BTRIM(u.record_status)) = 'active'
      AND u.user_id = :user_id

    LIMIT 1
),
notifications AS (
    SELECT
        COUNT(*) AS unread_count

    FROM sgs_notice_board

    WHERE is_read = FALSE
),
classes AS (
    SELECT COALESCE(
        json_agg(row_to_json(class_row) ORDER BY class_row.class_name),
        '[]'::json
    ) AS data
    FROM (
        SELECT class_id, MIN(TRIM(class_name)) AS class_name
        FROM public.sgs_class_master
        WHERE record_status = 'Active'
          AND class_id IS NOT NULL
          AND NULLIF(TRIM(class_name), '') IS NOT NULL
        GROUP BY class_id
    ) class_row
),
sections AS (
    SELECT COALESCE(
        json_agg(row_to_json(section_row) ORDER BY section_row.class_id, section_row.section_name),
        '[]'::json
    ) AS data
    FROM (
        SELECT DISTINCT class_id, NULLIF(TRIM(section_name), '') AS section_name
        FROM public.sgs_class_master
        WHERE record_status = 'Active'
          AND class_id IS NOT NULL
          AND NULLIF(TRIM(section_name), '') IS NOT NULL
    ) section_row
),
subjects AS (
    SELECT COALESCE(
        json_agg(row_to_json(subject_row) ORDER BY subject_row.class_id, subject_row.normalized_name),
        '[]'::json
    ) AS data
    FROM (
        SELECT
            sm.class_id,
            LOWER(TRIM(sm.subject_name)) AS normalized_name,
            MIN(TRIM(sm.subject_name)) AS subject_name
        FROM public.sgs_subject_master sm
        WHERE sm.record_status = 'Active'
          AND NULLIF(TRIM(sm.subject_name), '') IS NOT NULL
          AND EXISTS (
              SELECT 1
              FROM public.sgs_class_master cm
              WHERE cm.class_id = sm.class_id
                AND cm.record_status = 'Active'
          )
        GROUP BY sm.class_id, LOWER(TRIM(sm.subject_name))
    ) subject_row
),
assessment_types AS (
    SELECT COALESCE(
        json_agg(type_row.assessment_type ORDER BY type_row.assessment_type),
        '[]'::json
    ) AS data
    FROM (
        SELECT DISTINCT TRIM(assessment_type::text) AS assessment_type
        FROM public.sgs_assessments
        WHERE record_status = 'Active'
          AND NULLIF(TRIM(assessment_type::text), '') IS NOT NULL
    ) type_row
),
options AS (
    SELECT json_build_object(
        'classes', (SELECT data FROM classes),
        'sections', (SELECT data FROM sections),
        'subjects', (SELECT data FROM subjects),
        'assessment_types', (SELECT data FROM assessment_types)
    ) AS data
)

SELECT
    (SELECT row_to_json(summary) FROM summary) AS summary,

    (SELECT data FROM performance) AS performance,
    (SELECT row_to_json(pass_fail) FROM pass_fail) AS pass_fail,
    (SELECT data FROM headmaster) AS headmaster,
    (SELECT unread_count FROM notifications) AS unread_count,
    (SELECT data FROM options) AS options;
"""


# =====================================================
# DASHBOARD API
# =====================================================

@router.get("/")
def dashboard_core(
    db: Session = Depends(get_db),
    current_user: dict = Depends(require_headmaster)
):
    started_at = perf_counter()

    print("\n[DASHBOARD] ROUTE ENTERED", flush=True)

    try:
        # -------------------------------------------------
        # STEP 1: DATABASE CONNECTION
        # -------------------------------------------------

        connection_started = perf_counter()

        print("[DASHBOARD] BEFORE DB CONNECTION", flush=True)

        db.connection()

        connection_duration = perf_counter() - connection_started

        print(
            f"[DASHBOARD] DB CONNECTION READY: "
            f"{connection_duration:.3f} seconds",
            flush=True
        )

        # -------------------------------------------------
        # STEP 2: EXECUTE DASHBOARD SQL
        # -------------------------------------------------

        query_started = perf_counter()

        print("[DASHBOARD] BEFORE SQL QUERY", flush=True)

        result = (
            db.execute(
                text(DASHBOARD_QUERY),
                {"user_id": int(current_user["user_id"])}
            )
            .mappings()
            .fetchone()
        )

        query_duration = perf_counter() - query_started

        print(
            f"[DASHBOARD] SQL QUERY COMPLETED: "
            f"{query_duration:.3f} seconds",
            flush=True
        )

        # -------------------------------------------------
        # STEP 3: HANDLE EMPTY RESULT
        # -------------------------------------------------

        if not result:
            print("[DASHBOARD] EMPTY RESULT", flush=True)

            return {
                "summary": {},
                "performance": [],
                "pass_fail": [
                    {"name": "Pass", "value": None},
                    {"name": "Fail", "value": None},
                ],
                "headmaster": {},
                "unread_count": 0,
                "options": {
                    "classes": [],
                    "sections": [],
                    "subjects": [],
                    "assessment_types": [],
                },
            }

        # -------------------------------------------------
        # STEP 4: BUILD RESPONSE
        # -------------------------------------------------

        row = dict(result)

        pass_fail_data = row.get("pass_fail") or {}

        response = {
            "summary": row.get("summary") or {},
            "performance": row.get("performance") or [],
            "pass_fail": [
                {
                    "name": "Pass",
                    "value": pass_fail_data.get("pass_percentage"),
                },
                {
                    "name": "Fail",
                    "value": pass_fail_data.get("fail_percentage"),
                },
            ],
            "headmaster": row.get("headmaster") or {},
            "unread_count": row.get("unread_count") or 0,
            "options": row.get("options") or {
                "classes": [],
                "sections": [],
                "subjects": [],
                "assessment_types": [],
            },
        }

        # -------------------------------------------------
        # STEP 5: TOTAL EXECUTION TIME
        # -------------------------------------------------

        total_duration = perf_counter() - started_at

        print(
            f"[DASHBOARD] TOTAL ENDPOINT TIME: "
            f"{total_duration:.3f} seconds",
            flush=True
        )

        logger.info(
            "[DASHBOARD] Completed successfully in %.3f seconds",
            total_duration
        )

        return response

    except Exception as exc:

        total_duration = perf_counter() - started_at

        print(
            f"[DASHBOARD] ERROR AFTER {total_duration:.3f} seconds",
            flush=True
        )

        print(
            f"[DASHBOARD] ERROR TYPE: {type(exc).__name__}",
            flush=True
        )

        print(
            f"[DASHBOARD] ERROR DETAILS: {str(exc)}",
            flush=True
        )

        logger.exception(
            "[DASHBOARD] Failed after %.3f seconds",
            total_duration
        )

        raise


VALID_RESULT_FILTER = """
    a.record_status = 'Active'
    AND r.record_status = 'Active'
    AND COALESCE(r.is_absent, FALSE) = FALSE
    AND r.marks_obtained IS NOT NULL
    AND a.max_marks IS NOT NULL
    AND a.max_marks > 0
"""

CLASS_SCOPE_JOIN = """
LEFT JOIN LATERAL (
    SELECT
        MIN(NULLIF(TRIM(cm.class_name), '')) AS class_name,
        CASE
            WHEN NULLIF(TRIM(s.section), '') IS NOT NULL THEN
                MIN(NULLIF(TRIM(cm.section_name), '')) FILTER (
                    WHERE LOWER(TRIM(cm.section_name)) =
                          LOWER(TRIM(s.section))
                )
            WHEN COUNT(DISTINCT NULLIF(TRIM(cm.section_name), '')) = 1 THEN
                MIN(NULLIF(TRIM(cm.section_name), ''))
            ELSE NULL
        END AS section_name
    FROM public.sgs_class_master cm
    WHERE cm.class_id = s.class_id
      AND cm.record_status = 'Active'
) class_scope ON TRUE
"""


def assessment_type_filter(value: str, params: dict) -> str:
    selected = (value or "ALL").strip()
    if selected.upper() == "ALL":
        return ""
    if selected.upper() == "EXAM":
        return "AND a.exam_id IS NOT NULL"
    if selected.startswith("TYPE:") and selected[5:].strip():
        params["assessment_type"] = selected[5:].strip()
        return "AND a.assessment_type::text = :assessment_type"
    raise HTTPException(
        status_code=422,
        detail="Unsupported assessment type filter",
    )


def percentage(numerator, denominator):
    if not denominator:
        return None
    return round(float(numerator) / float(denominator) * 100, 2)


@router.get("/trend")
def dashboard_trend(
    period: str = Query(default="monthly", pattern="^(weekly|monthly)$"),
    assessment_type: str = Query(default="ALL", max_length=120),
    db: Session = Depends(get_db),
):
    bucket = (
        "DATE_TRUNC('week', a.assessment_date)"
        if period == "weekly"
        else "DATE_TRUNC('month', a.assessment_date)"
    )
    params = {}
    type_filter = assessment_type_filter(assessment_type, params)
    rows = db.execute(
        text(f"""
            SELECT
                {bucket} AS period,
                ROUND(
                    COUNT(*) FILTER (
                        WHERE r.marks_obtained::numeric >= a.max_marks::numeric * 0.35
                    )::numeric / NULLIF(COUNT(*), 0) * 100,
                    2
                ) AS pass_percentage,
                ROUND(
                    COUNT(*) FILTER (
                        WHERE r.marks_obtained::numeric < a.max_marks::numeric * 0.35
                    )::numeric / NULLIF(COUNT(*), 0) * 100,
                    2
                ) AS fail_percentage
            FROM public.sgs_assessments a
            JOIN public.sgs_assessment_results r
              ON r.assessment_id = a.assessment_id
            WHERE {VALID_RESULT_FILTER}
              AND a.assessment_date IS NOT NULL
              {type_filter}
            GROUP BY {bucket}
            ORDER BY period
        """),
        params,
    ).mappings().all()

    return [
        {
            "period": row["period"].isoformat() if row["period"] else None,
            "pass_percentage": (
                float(row["pass_percentage"])
                if row["pass_percentage"] is not None
                else None
            ),
            "fail_percentage": (
                float(row["fail_percentage"])
                if row["fail_percentage"] is not None
                else None
            ),
        }
        for row in rows
    ]


@router.get("/class-comparison")
def dashboard_class_comparison(
    assessment_type: str = Query(default="ALL", max_length=120),
    db: Session = Depends(get_db),
):
    class_rows = db.execute(
        text("""
            SELECT
                class_id,
                MIN(TRIM(class_name)) AS class_name,
                COALESCE(NULLIF(TRIM(section_name), ''), 'No Section') AS section
            FROM public.sgs_class_master
            WHERE record_status = 'Active'
              AND class_id IS NOT NULL
              AND NULLIF(TRIM(class_name), '') IS NOT NULL
            GROUP BY
                class_id,
                COALESCE(NULLIF(TRIM(section_name), ''), 'No Section')
            ORDER BY class_name, section
        """)
    ).mappings().all()

    params = {}
    type_filter = assessment_type_filter(assessment_type, params)
    stat_rows = db.execute(
        text(f"""
            WITH student_scope AS (
                SELECT
                    s.student_id,
                    s.class_id,
                    NULLIF(TRIM(s.section), '') AS student_section,
                    class_scope.section_name
                FROM public.sgs_student_master s
                {CLASS_SCOPE_JOIN}
                WHERE s.record_status = 'Active'
                  AND s.class_id IS NOT NULL
                  AND EXISTS (
                      SELECT 1
                      FROM public.sgs_class_master cm
                      WHERE cm.class_id = s.class_id
                        AND cm.record_status = 'Active'
                  )
            ),
            valid_attempts AS (
                SELECT
                    scope.class_id,
                    COALESCE(
                        scope.student_section,
                        scope.section_name,
                        NULLIF(TRIM(a.section), ''),
                        'No Section'
                    ) AS section,
                    r.marks_obtained::numeric AS marks_obtained,
                    a.max_marks::numeric AS max_marks
                FROM public.sgs_assessments a
                JOIN public.sgs_assessment_results r
                  ON r.assessment_id = a.assessment_id
                JOIN student_scope scope
                  ON scope.student_id = r.student_id
                WHERE {VALID_RESULT_FILTER}
                  {type_filter}
            )
            SELECT
                class_id,
                section,
                COUNT(*) AS total_count,
                COUNT(*) FILTER (
                    WHERE marks_obtained >= max_marks * 0.35
                ) AS pass_count,
                COUNT(*) FILTER (
                    WHERE marks_obtained < max_marks * 0.35
                ) AS fail_count
            FROM valid_attempts
            GROUP BY class_id, section
        """),
        params,
    ).mappings().all()

    classes = {}
    for row in class_rows:
        class_id = row["class_id"]
        class_item = classes.setdefault(
            class_id,
            {
                "class_id": class_id,
                "class_name": row["class_name"],
                "pass_percentage": None,
                "fail_percentage": None,
                "has_data": False,
                "sections": [],
            },
        )
        class_item["sections"].append({
            "section": row["section"],
            "pass_percentage": None,
            "fail_percentage": None,
            "has_data": False,
        })

    class_stats = {}
    for row in stat_rows:
        total = int(row["total_count"] or 0)
        passes = int(row["pass_count"] or 0)
        fails = int(row["fail_count"] or 0)
        class_id = row["class_id"]
        section_name = row["section"]
        class_stat = class_stats.setdefault(
            class_id,
            {"total": 0, "passes": 0, "fails": 0},
        )
        class_stat["total"] += total
        class_stat["passes"] += passes
        class_stat["fails"] += fails

        class_item = classes.get(class_id)
        if not class_item:
            continue
        section_item = next(
            (
                item
                for item in class_item["sections"]
                if item["section"] == section_name
            ),
            None,
        )
        if section_item is None:
            section_item = {
                "section": section_name,
                "pass_percentage": None,
                "fail_percentage": None,
                "has_data": False,
            }
            class_item["sections"].append(section_item)
        section_item.update({
            "pass_percentage": percentage(passes, total),
            "fail_percentage": percentage(fails, total),
            "has_data": total > 0,
        })

    for class_id, class_item in classes.items():
        stats = class_stats.get(class_id, {})
        total = stats.get("total", 0)
        class_item.update({
            "pass_percentage": percentage(stats.get("passes", 0), total),
            "fail_percentage": percentage(stats.get("fails", 0), total),
            "has_data": total > 0,
        })
        class_item["sections"].sort(key=lambda item: item["section"])

    return sorted(
        classes.values(),
        key=lambda item: (item["class_name"], item["class_id"]),
    )


@router.get("/subject-comparison")
def dashboard_subject_comparison(
    class_id: int | None = Query(default=None, gt=0),
    section: str | None = Query(default=None, max_length=100),
    assessment_type: str = Query(default="ALL", max_length=120),
    db: Session = Depends(get_db),
):
    params = {}
    filters = []
    if class_id is not None:
        params["class_id"] = class_id
        filters.append("AND s.class_id = :class_id")
    if section and section.strip():
        params["section"] = section.strip()
        filters.append("""
            AND LOWER(TRIM(COALESCE(
                NULLIF(TRIM(s.section), ''),
                class_scope.section_name,
                NULLIF(TRIM(a.section), ''),
                'No Section'
            ))) = LOWER(:section)
        """)
    type_filter = assessment_type_filter(assessment_type, params)
    rows = db.execute(
        text(f"""
            WITH subject_results AS (
                SELECT
                    NULLIF(TRIM(a.subject), '') AS subject,
                    r.marks_obtained::numeric AS marks_obtained,
                    a.max_marks::numeric AS max_marks
                FROM public.sgs_assessments a
                JOIN public.sgs_assessment_results r
                  ON r.assessment_id = a.assessment_id
                JOIN public.sgs_student_master s
                  ON s.student_id = r.student_id
                {CLASS_SCOPE_JOIN}
                WHERE {VALID_RESULT_FILTER}
                  AND s.record_status = 'Active'
                  AND NULLIF(TRIM(a.subject), '') IS NOT NULL
                  {" ".join(filters)}
                  {type_filter}
            )
            SELECT
                subject,
                ROUND(
                    COUNT(*) FILTER (
                        WHERE marks_obtained >= max_marks * 0.35
                    )::numeric / NULLIF(COUNT(*), 0) * 100,
                    2
                ) AS pass_percentage,
                ROUND(
                    COUNT(*) FILTER (
                        WHERE marks_obtained < max_marks * 0.35
                    )::numeric / NULLIF(COUNT(*), 0) * 100,
                    2
                ) AS fail_percentage
            FROM subject_results
            GROUP BY subject
            ORDER BY subject
        """),
        params,
    ).mappings().all()

    return [
        {
            "subject": row["subject"],
            "pass_percentage": (
                float(row["pass_percentage"])
                if row["pass_percentage"] is not None
                else None
            ),
            "fail_percentage": (
                float(row["fail_percentage"])
                if row["fail_percentage"] is not None
                else None
            ),
        }
        for row in rows
    ]


@router.get("/support")
def dashboard_student_support(
    class_id: int | None = Query(default=None, gt=0),
    section: str | None = Query(default=None, max_length=100),
    subject: str | None = Query(default=None, max_length=200),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=10, le=15),
    db: Session = Depends(get_db),
):
    section = section.strip() if section else None
    subject = subject.strip() if subject else None
    if class_id is None and not section and not subject:
        return {
            "items": [],
            "page": page,
            "page_size": page_size,
            "total": 0,
            "pages": 0,
        }

    params = {"limit": page_size, "offset": (page - 1) * page_size}
    filters = []
    if class_id is not None:
        params["class_id"] = class_id
        filters.append("AND s.class_id = :class_id")
    if section:
        params["section"] = section
        filters.append("""
            AND LOWER(TRIM(COALESCE(
                NULLIF(TRIM(s.section), ''),
                class_scope.section_name,
                NULLIF(TRIM(a.section), ''),
                'No Section'
            ))) = LOWER(:section)
        """)
    if subject:
        params["subject"] = subject
        filters.append("AND LOWER(TRIM(a.subject)) = LOWER(:subject)")
    filter_sql = "\n".join(filters)

    support_cte = f"""
        WITH support AS (
            SELECT
                s.student_id,
                s.full_name AS student_name,
                s.admission_no,
                s.roll_no,
                COALESCE(
                    NULLIF(TRIM(s.section), ''),
                    class_scope.section_name,
                    NULLIF(TRIM(a.section), ''),
                    'No Section'
                ) AS section,
                SUM(r.marks_obtained::numeric) AS total_obtained,
                SUM(a.max_marks::numeric) AS total_maximum
            FROM public.sgs_assessments a
            JOIN public.sgs_assessment_results r
              ON r.assessment_id = a.assessment_id
            JOIN public.sgs_student_master s
              ON s.student_id = r.student_id
            {CLASS_SCOPE_JOIN}
            WHERE {VALID_RESULT_FILTER}
              AND s.record_status = 'Active'
              {filter_sql}
            GROUP BY
                s.student_id,
                s.full_name,
                s.admission_no,
                s.roll_no,
                COALESCE(
                    NULLIF(TRIM(s.section), ''),
                    class_scope.section_name,
                    NULLIF(TRIM(a.section), ''),
                    'No Section'
                )
        ),
        final_support AS (
            SELECT
                *,
                ROUND(
                    total_obtained / NULLIF(total_maximum, 0) * 100,
                    2
                ) AS academic_percentage
            FROM support
        )
    """
    rows = db.execute(
        text(support_cte + """
            SELECT
                student_id,
                student_name,
                admission_no,
                roll_no,
                section,
                academic_percentage
            FROM final_support
            WHERE academic_percentage < 40
            ORDER BY academic_percentage, student_name
            LIMIT :limit OFFSET :offset
        """),
        params,
    ).mappings().all()
    count = db.execute(
        text(support_cte + """
            SELECT COUNT(*) AS total
            FROM final_support
            WHERE academic_percentage < 40
        """),
        params,
    ).mappings().one()
    total = int(count["total"] or 0)

    return {
        "items": [
            {
                **dict(row),
                "academic_percentage": float(row["academic_percentage"]),
            }
            for row in rows
        ],
        "page": page,
        "page_size": page_size,
        "total": total,
        "pages": (total + page_size - 1) // page_size,
    }
