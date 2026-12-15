from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.database import get_db
from saraswati_tenant.context import current_school

router = APIRouter()

VALID_ASSESSMENT_TYPES = {"ALL", "EXAM", "TEST", "QUIZ"}
VALID_PERIODS = {"weekly", "monthly"}

@router.get("/")
def dashboard_core(db: Session = Depends(get_db)):
    tenant_id = current_school().tenant_id

    summary = db.execute(text("""
        SELECT
            (SELECT COUNT(*) FROM public.student_master s
             WHERE s.tenant_id = :tenant_id) AS total_students,
            (SELECT COUNT(*) FROM public.student_master s
             WHERE s.tenant_id = :tenant_id AND s.is_active IS TRUE
               AND LOWER(BTRIM(COALESCE(s.record_status, 'Active'))) = 'active') AS active_students,
            (SELECT COUNT(*) FROM public.student_master s
             WHERE s.tenant_id = :tenant_id AND NOT (s.is_active IS TRUE
               AND LOWER(BTRIM(COALESCE(s.record_status, 'Active'))) = 'active')) AS inactive_students,
            (SELECT COUNT(*) FROM public.teacher_master t
             WHERE t.tenant_id = :tenant_id) AS total_teachers,
            (SELECT COUNT(*) FROM public.teacher_master t
             WHERE t.tenant_id = :tenant_id AND t.is_active IS TRUE) AS active_teachers,
            (SELECT COUNT(*) FROM public.teacher_master t
             WHERE t.tenant_id = :tenant_id AND t.is_active IS NOT TRUE) AS inactive_teachers,
            (SELECT COUNT(DISTINCT c.class_id) FROM public.class_master c
             WHERE c.tenant_id = :tenant_id
               AND c.record_status = 'Active'
               AND c.class_id IS NOT NULL
               AND NULLIF(TRIM(c.class_name), '') IS NOT NULL) AS total_classes,
            (SELECT ROUND(
                COUNT(*) FILTER (WHERE r.marks_obtained::numeric >= a.max_marks::numeric * 0.35)::numeric
                / NULLIF(COUNT(*), 0) * 100, 2)
             FROM public.assessments a
             JOIN public.assessment_results r
               ON r.tenant_id = a.tenant_id
              AND r.assessment_id = a.assessment_id
             WHERE a.tenant_id = :tenant_id
               AND a.record_status = 'Active'
               AND r.record_status = 'Active'
               AND COALESCE(r.is_absent, FALSE) = FALSE
               AND r.marks_obtained IS NOT NULL
               AND a.max_marks IS NOT NULL
               AND a.max_marks > 0) AS pass_percentage
    """), {"tenant_id": tenant_id}).mappings().fetchone()

    pass_fail = db.execute(text("""
        SELECT
            ROUND(COUNT(*) FILTER (
                WHERE r.marks_obtained::numeric >= a.max_marks::numeric * 0.35
            )::numeric / NULLIF(COUNT(*), 0) * 100, 2) AS pass_percentage,
            ROUND(COUNT(*) FILTER (
                WHERE r.marks_obtained::numeric < a.max_marks::numeric * 0.35
            )::numeric / NULLIF(COUNT(*), 0) * 100, 2) AS fail_percentage
        FROM public.assessments a
        JOIN public.assessment_results r
          ON r.tenant_id = a.tenant_id
         AND r.assessment_id = a.assessment_id
        WHERE a.tenant_id = :tenant_id
          AND a.record_status = 'Active'
          AND r.record_status = 'Active'
          AND COALESCE(r.is_absent, FALSE) = FALSE
          AND r.marks_obtained IS NOT NULL
          AND a.max_marks IS NOT NULL
          AND a.max_marks > 0
    """), {"tenant_id": tenant_id}).mappings().fetchone()

    classes = db.execute(text("""
        SELECT c.class_id, MIN(TRIM(c.class_name)) AS class_name
        FROM public.class_master c
        WHERE c.tenant_id = :tenant_id
          AND c.record_status = 'Active'
          AND c.class_id IS NOT NULL
          AND NULLIF(TRIM(c.class_name), '') IS NOT NULL
        GROUP BY c.class_id
        ORDER BY class_name, c.class_id
    """), {"tenant_id": tenant_id}).mappings().all()

    sections = db.execute(text("""
        SELECT DISTINCT c.class_id, NULLIF(TRIM(c.section_name), '') AS section_name
        FROM public.class_master c
        WHERE c.tenant_id = :tenant_id
          AND c.record_status = 'Active'
          AND c.class_id IS NOT NULL
          AND NULLIF(TRIM(c.section_name), '') IS NOT NULL
        ORDER BY c.class_id, section_name
    """), {"tenant_id": tenant_id}).mappings().all()

    subjects = db.execute(text("""
        SELECT sm.class_id, LOWER(TRIM(sm.subject_name)) AS normalized_name,
               MIN(sm.subject_name) AS subject_name
        FROM public.subject_master sm
        WHERE sm.tenant_id = :tenant_id
          AND sm.record_status = 'Active'
          AND NULLIF(TRIM(sm.subject_name), '') IS NOT NULL
          AND EXISTS (
              SELECT 1 FROM public.class_master c
              WHERE c.tenant_id = sm.tenant_id
                AND c.class_id = sm.class_id
                AND c.record_status = 'Active'
          )
        GROUP BY sm.class_id, LOWER(TRIM(sm.subject_name))
        ORDER BY sm.class_id, MIN(LOWER(TRIM(sm.subject_name)))
    """), {"tenant_id": tenant_id}).mappings().all()

    unread = db.execute(text("""
        SELECT COUNT(*) AS unread_count
        FROM public.notice_board n
        WHERE n.tenant_id = :tenant_id
          AND n.is_read = FALSE
    """), {"tenant_id": tenant_id}).mappings().fetchone()

    pf = dict(pass_fail or {})
    return {
        "summary": dict(summary or {}),
        "pass_fail": [
            {
                "name": "Pass",
                "value": float(pf["pass_percentage"]) if pf.get("pass_percentage") is not None else None,
            },
            {
                "name": "Fail",
                "value": float(pf["fail_percentage"]) if pf.get("fail_percentage") is not None else None,
            },
        ],
        "performance": [],
        "options": {
            "classes": [dict(row) for row in classes],
            "sections": [dict(row) for row in sections],
            "subjects": [dict(row) for row in subjects],
        },
        "headmaster": {},
        "unread_count": dict(unread or {}).get("unread_count", 0),
    }


def normalize_assessment_type(value: str | None) -> str:
    normalized = (value or "ALL").strip().upper()
    return normalized if normalized in VALID_ASSESSMENT_TYPES else "ALL"


@router.get("/trend")
def dashboard_trend(
    period: str = Query(default="monthly"),
    assessment_type: str = Query(default="ALL"),
    db: Session = Depends(get_db),
):
    tenant_id = current_school().tenant_id
    period = period.lower()
    if period not in VALID_PERIODS:
        period = "monthly"
    assessment_type = normalize_assessment_type(assessment_type)

    bucket = "DATE_TRUNC('week', a.assessment_date)" if period == "weekly" else "DATE_TRUNC('month', a.assessment_date)"
    type_filter = ""
    params = {"tenant_id": tenant_id}
    if assessment_type != "ALL":
        type_filter = "AND LOWER(TRIM(COALESCE(a.assessment_type, ''))) = LOWER(:assessment_type)"
        params["assessment_type"] = assessment_type

    rows = db.execute(text(f"""
        SELECT {bucket} AS period,
            ROUND(COUNT(*) FILTER (
                WHERE r.marks_obtained::numeric >= a.max_marks::numeric * 0.35
            )::numeric / NULLIF(COUNT(*), 0) * 100, 2) AS pass_percentage,
            ROUND(COUNT(*) FILTER (
                WHERE r.marks_obtained::numeric < a.max_marks::numeric * 0.35
            )::numeric / NULLIF(COUNT(*), 0) * 100, 2) AS fail_percentage
        FROM public.assessments a
        JOIN public.assessment_results r
          ON r.tenant_id = a.tenant_id
         AND r.assessment_id = a.assessment_id
        WHERE a.tenant_id = :tenant_id
          AND a.record_status = 'Active'
          AND r.record_status = 'Active'
          AND a.assessment_date IS NOT NULL
          AND COALESCE(r.is_absent, FALSE) = FALSE
          AND r.marks_obtained IS NOT NULL
          AND a.max_marks IS NOT NULL
          AND a.max_marks > 0
          {type_filter}
        GROUP BY {bucket}
        ORDER BY period
    """), params).mappings().all()

    return [
        {
            "period": row["period"].isoformat() if row["period"] else None,
            "pass_percentage": float(row["pass_percentage"]) if row["pass_percentage"] is not None else None,
            "fail_percentage": float(row["fail_percentage"]) if row["fail_percentage"] is not None else None,
        }
        for row in rows
    ]


@router.get("/class-comparison")
def dashboard_class_comparison(
    assessment_type: str = Query(default="ALL"),
    db: Session = Depends(get_db),
):
    tenant_id = current_school().tenant_id
    assessment_type = normalize_assessment_type(assessment_type)
    type_filter = ""
    params = {"tenant_id": tenant_id}
    if assessment_type != "ALL":
        type_filter = "AND LOWER(TRIM(COALESCE(a.assessment_type, ''))) = LOWER(:assessment_type)"
        params["assessment_type"] = assessment_type

    rows = db.execute(text(f"""
        WITH classes AS (
            SELECT c.tenant_id, c.class_id, MIN(c.class_name) AS class_name
            FROM public.class_master c
            WHERE c.tenant_id = :tenant_id
              AND c.record_status = 'Active'
              AND c.class_id IS NOT NULL
              AND NULLIF(TRIM(c.class_name), '') IS NOT NULL
            GROUP BY c.tenant_id, c.class_id
        ),
        master_sections AS (
            SELECT c.tenant_id, c.class_id,
                   COALESCE(NULLIF(TRIM(c.section_name), ''), 'No Section') AS section,
                   LOWER(COALESCE(NULLIF(TRIM(c.section_name), ''), 'No Section')) AS section_key
            FROM public.class_master c
            WHERE c.tenant_id = :tenant_id
              AND c.record_status = 'Active'
              AND c.class_id IS NOT NULL
            GROUP BY c.tenant_id, c.class_id,
                     COALESCE(NULLIF(TRIM(c.section_name), ''), 'No Section'),
                     LOWER(COALESCE(NULLIF(TRIM(c.section_name), ''), 'No Section'))
        ),
        valid_attempts AS (
            SELECT a.tenant_id, a.class_id,
                   COALESCE(NULLIF(TRIM(a.section), ''), 'No Section') AS section,
                   LOWER(COALESCE(NULLIF(TRIM(a.section), ''), 'No Section')) AS section_key,
                   r.marks_obtained::numeric AS marks_obtained,
                   a.max_marks::numeric AS max_marks
            FROM public.assessments a
            JOIN public.assessment_results r
              ON r.tenant_id = a.tenant_id
             AND r.assessment_id = a.assessment_id
            WHERE a.tenant_id = :tenant_id
              AND a.record_status = 'Active'
              AND r.record_status = 'Active'
              AND COALESCE(r.is_absent, FALSE) = FALSE
              AND r.marks_obtained IS NOT NULL
              AND a.max_marks IS NOT NULL
              AND a.max_marks > 0
              AND EXISTS (
                  SELECT 1
                  FROM classes c
                  WHERE c.tenant_id = a.tenant_id
                    AND c.class_id = a.class_id
              )
              {type_filter}
        ),
        class_stats AS (
            SELECT tenant_id, class_id, COUNT(*) AS valid_attempts,
                   COUNT(*) FILTER (WHERE marks_obtained >= max_marks * 0.35) AS pass_attempts,
                   COUNT(*) FILTER (WHERE marks_obtained < max_marks * 0.35) AS fail_attempts
            FROM valid_attempts
            GROUP BY tenant_id, class_id
        ),
        section_stats AS (
            SELECT tenant_id, class_id, section, section_key, COUNT(*) AS valid_attempts,
                   COUNT(*) FILTER (WHERE marks_obtained >= max_marks * 0.35) AS pass_attempts,
                   COUNT(*) FILTER (WHERE marks_obtained < max_marks * 0.35) AS fail_attempts
            FROM valid_attempts
            GROUP BY tenant_id, class_id, section, section_key
        ),
        section_rows AS (
            SELECT ms.tenant_id, ms.class_id, ms.section,
                   CASE WHEN ss.valid_attempts > 0
                        THEN ROUND(ss.pass_attempts::numeric / ss.valid_attempts * 100, 2)
                        ELSE NULL
                   END AS pass_percentage,
                   CASE WHEN ss.valid_attempts > 0
                        THEN ROUND(ss.fail_attempts::numeric / ss.valid_attempts * 100, 2)
                        ELSE NULL
                   END AS fail_percentage,
                   COALESCE(ss.valid_attempts, 0) > 0 AS has_data
            FROM master_sections ms
            LEFT JOIN section_stats ss
              ON ss.tenant_id = ms.tenant_id
             AND ss.class_id = ms.class_id
             AND ss.section_key = ms.section_key

            UNION ALL

            SELECT ss.tenant_id, ss.class_id, ss.section,
                   ROUND(ss.pass_attempts::numeric / ss.valid_attempts * 100, 2) AS pass_percentage,
                   ROUND(ss.fail_attempts::numeric / ss.valid_attempts * 100, 2) AS fail_percentage,
                   TRUE AS has_data
            FROM section_stats ss
            WHERE NOT EXISTS (
                SELECT 1
                FROM master_sections ms
                WHERE ms.tenant_id = ss.tenant_id
                  AND ms.class_id = ss.class_id
                  AND ms.section_key = ss.section_key
            )
        )
        SELECT c.class_id, c.class_name,
               CASE WHEN cs.valid_attempts > 0
                    THEN ROUND(cs.pass_attempts::numeric / cs.valid_attempts * 100, 2)
                    ELSE NULL
               END AS pass_percentage,
               CASE WHEN cs.valid_attempts > 0
                    THEN ROUND(cs.fail_attempts::numeric / cs.valid_attempts * 100, 2)
                    ELSE NULL
               END AS fail_percentage,
               COALESCE(cs.valid_attempts, 0) > 0 AS has_data,
               COALESCE(
                   JSON_AGG(
                       JSON_BUILD_OBJECT(
                           'section', sr.section,
                           'pass_percentage', sr.pass_percentage,
                           'fail_percentage', sr.fail_percentage,
                           'has_data', sr.has_data
                       ) ORDER BY sr.section
                   ) FILTER (WHERE sr.class_id IS NOT NULL),
                   '[]'::json
               ) AS sections
        FROM classes c
        LEFT JOIN class_stats cs
          ON cs.tenant_id = c.tenant_id
         AND cs.class_id = c.class_id
        LEFT JOIN section_rows sr
          ON sr.tenant_id = c.tenant_id
         AND sr.class_id = c.class_id
        GROUP BY c.tenant_id, c.class_id, c.class_name,
                 cs.valid_attempts, cs.pass_attempts, cs.fail_attempts
        ORDER BY c.class_name, c.class_id
    """), params).mappings().all()

    return [
        {
            "class_id": row["class_id"],
            "class_name": row["class_name"],
            "pass_percentage": float(row["pass_percentage"]) if row["pass_percentage"] is not None else None,
            "fail_percentage": float(row["fail_percentage"]) if row["fail_percentage"] is not None else None,
            "has_data": row["has_data"],
            "sections": row["sections"] or [],
        }
        for row in rows
    ]


@router.get("/subject-comparison")
def dashboard_subject_comparison(
    class_id: int | None = Query(default=None, gt=0),
    section: str | None = None,
    assessment_type: str = Query(default="ALL"),
    db: Session = Depends(get_db),
):
    tenant_id = current_school().tenant_id
    assessment_type = normalize_assessment_type(assessment_type)
    if section:
        section = section.strip()[:100]

    class_filter = ""
    section_filter = ""
    params = {"tenant_id": tenant_id}
    if class_id is not None:
        class_filter = "AND sm.class_id = :class_id"
        params["class_id"] = class_id
    if section is not None:
        section_filter = "AND TRIM(COALESCE(a.section, '')) = :section"
        params["section"] = section

    type_filter = ""
    if assessment_type != "ALL":
        type_filter = "AND LOWER(TRIM(COALESCE(a.assessment_type, ''))) = LOWER(:assessment_type)"
        params["assessment_type"] = assessment_type

    rows = db.execute(text(f"""
        WITH valid_subjects AS (
            SELECT LOWER(TRIM(sm.subject_name)) AS normalized_name,
                   sm.class_id,
                   MIN(TRIM(sm.subject_name)) AS subject_name
            FROM public.subject_master sm
            JOIN public.class_master c
              ON c.tenant_id = sm.tenant_id
             AND c.class_id = sm.class_id
            WHERE sm.tenant_id = :tenant_id
              AND c.record_status = 'Active'
              AND sm.record_status = 'Active'
              AND NULLIF(TRIM(sm.subject_name), '') IS NOT NULL
              {class_filter}
            GROUP BY sm.class_id, LOWER(TRIM(sm.subject_name))
        ),
        subject_results AS (
            SELECT vs.class_id, vs.normalized_name, vs.subject_name,
                   r.marks_obtained, a.max_marks
            FROM valid_subjects vs
            JOIN public.assessments a
              ON a.tenant_id = :tenant_id
             AND a.class_id = vs.class_id
             AND LOWER(TRIM(COALESCE(a.subject, ''))) = vs.normalized_name
            JOIN public.assessment_results r
              ON r.tenant_id = a.tenant_id
             AND r.assessment_id = a.assessment_id
            WHERE a.record_status = 'Active'
              AND r.record_status = 'Active'
              AND COALESCE(r.is_absent, FALSE) = FALSE
              AND r.marks_obtained IS NOT NULL
              AND a.max_marks IS NOT NULL
              AND a.max_marks > 0
              {section_filter}
              {type_filter}
        )
        SELECT subject_name,
               ROUND(COUNT(*) FILTER (WHERE marks_obtained::numeric >= max_marks::numeric * 0.35)::numeric
                     / NULLIF(COUNT(*), 0) * 100, 2) AS pass_percentage,
               ROUND(COUNT(*) FILTER (WHERE marks_obtained::numeric < max_marks::numeric * 0.35)::numeric
                     / NULLIF(COUNT(*), 0) * 100, 2) AS fail_percentage
        FROM subject_results
        GROUP BY normalized_name, subject_name
        ORDER BY subject_name
    """), params).mappings().all()

    return [
        {
            "subject": row["subject_name"],
            "pass_percentage": float(row["pass_percentage"]) if row["pass_percentage"] is not None else None,
            "fail_percentage": float(row["fail_percentage"]) if row["fail_percentage"] is not None else None,
        }
        for row in rows
    ]


@router.get("/support")
def dashboard_student_support(
    class_id: int | None = Query(default=None, gt=0),
    section: str | None = None,
    subject: str | None = None,
    min_percentage: float = Query(default=0, ge=0, le=100),
    max_percentage: float = Query(default=40, ge=0, le=100),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=10, le=15),
    db: Session = Depends(get_db),
):
    if min_percentage > max_percentage:
        raise HTTPException(status_code=422, detail="min_percentage cannot exceed max_percentage")
    if not any([class_id, section and section.strip(), subject and subject.strip()]):
        return {"items": [], "page": page, "page_size": page_size, "total": 0, "pages": 0}

    tenant_id = current_school().tenant_id
    section = section.strip()[:100] if section else None
    subject = subject.strip()[:200] if subject else None
    offset = (page - 1) * page_size
    params = {
        "tenant_id": tenant_id,
        "limit": page_size,
        "offset": offset,
        "min_percentage": min_percentage,
        "max_percentage": max_percentage,
    }
    support_filters = []
    if class_id is not None:
        support_filters.append("s.class_id = :class_id")
        params["class_id"] = class_id
    if section is not None:
        support_filters.append("LOWER(TRIM(COALESCE(s.section, a.section, ''))) = LOWER(:section)")
        params["section"] = section
    if subject is not None:
        support_filters.append("LOWER(TRIM(COALESCE(a.subject, ''))) = LOWER(:subject)")
        params["subject"] = subject
    support_filter_sql = "".join(f"\n              AND {condition}" for condition in support_filters)

    query = f"""
        WITH subject_support AS (
            SELECT s.student_id,
                   s.full_name AS student_name,
                   s.admission_no,
                   s.roll_no,
                   COALESCE(NULLIF(TRIM(s.section), ''), NULLIF(TRIM(a.section), ''), 'No Section') AS section,
                   COALESCE(NULLIF(TRIM(a.subject), ''), 'Unspecified Subject') AS subject,
                   SUM(r.marks_obtained::numeric) AS total_obtained,
                   SUM(a.max_marks::numeric) AS total_max
            FROM public.assessment_results r
            JOIN public.assessments a
              ON a.tenant_id = r.tenant_id AND a.assessment_id = r.assessment_id
            JOIN public.student_master s
              ON s.tenant_id = r.tenant_id AND s.student_id = r.student_id
            JOIN public.class_master c
              ON c.tenant_id = s.tenant_id AND c.class_id = s.class_id
            WHERE r.tenant_id = :tenant_id
              AND a.record_status = 'Active'
              AND r.record_status = 'Active'
              AND s.record_status = 'Active'
              AND s.is_active = TRUE
              AND c.record_status = 'Active'
              AND COALESCE(r.is_absent, FALSE) = FALSE
              AND r.marks_obtained IS NOT NULL
              AND a.max_marks IS NOT NULL
              AND a.max_marks > 0
              {support_filter_sql}
            GROUP BY s.student_id, s.full_name, s.admission_no, s.roll_no,
                     s.section, a.section, COALESCE(NULLIF(TRIM(a.subject), ''), 'Unspecified Subject')
        ),
        final_support AS (
            SELECT *, ROUND(total_obtained / NULLIF(total_max, 0) * 100, 2) AS academic_percentage
            FROM subject_support
        )
        SELECT student_id, student_name, admission_no, roll_no, section, subject, academic_percentage
        FROM final_support
        WHERE academic_percentage BETWEEN :min_percentage AND :max_percentage
        ORDER BY academic_percentage ASC, student_name ASC, subject ASC
        LIMIT :limit OFFSET :offset
    """
    rows = db.execute(text(query), params).mappings().all()
    count_query = f"""
        WITH subject_support AS (
            SELECT s.student_id,
                   COALESCE(NULLIF(TRIM(a.subject), ''), 'Unspecified Subject') AS subject,
                   SUM(r.marks_obtained::numeric) AS total_obtained,
                   SUM(a.max_marks::numeric) AS total_max
            FROM public.assessment_results r
            JOIN public.assessments a
              ON a.tenant_id = r.tenant_id AND a.assessment_id = r.assessment_id
            JOIN public.student_master s
              ON s.tenant_id = r.tenant_id AND s.student_id = r.student_id
            JOIN public.class_master c
              ON c.tenant_id = s.tenant_id AND c.class_id = s.class_id
            WHERE r.tenant_id = :tenant_id
              AND a.record_status = 'Active'
              AND r.record_status = 'Active'
              AND s.record_status = 'Active'
              AND s.is_active = TRUE
              AND c.record_status = 'Active'
              AND COALESCE(r.is_absent, FALSE) = FALSE
              AND r.marks_obtained IS NOT NULL
              AND a.max_marks IS NOT NULL
              AND a.max_marks > 0
              {support_filter_sql}
            GROUP BY s.student_id, COALESCE(NULLIF(TRIM(a.subject), ''), 'Unspecified Subject')
        )
        SELECT COUNT(*) AS total
        FROM subject_support
        WHERE ROUND(total_obtained / NULLIF(total_max, 0) * 100, 2) BETWEEN :min_percentage AND :max_percentage
    """
    count = db.execute(text(count_query), params).mappings().fetchone()
    total = int(dict(count or {}).get("total", 0))
    return {
        "items": [dict(row) for row in rows],
        "page": page,
        "page_size": page_size,
        "total": total,
        "pages": (total + page_size - 1) // page_size,
    }
