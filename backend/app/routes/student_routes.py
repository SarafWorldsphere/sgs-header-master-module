from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
)
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.database import get_db
from saraswati_tenant.context import current_school

router = APIRouter()


# ===================== STUDENT CLASSES & SECTIONS =====================
@router.get("/classes")
def get_student_classes(db: Session = Depends(get_db)):
    query = """
        WITH active_classes AS (
            SELECT class_id, MIN(TRIM(class_name)) AS class_name
            FROM public.class_master
            WHERE tenant_id = :tenant_id
              AND record_status = 'Active'
              AND class_id IS NOT NULL
              AND NULLIF(TRIM(class_name), '') IS NOT NULL
            GROUP BY class_id
        ),
        active_sections AS (
            SELECT DISTINCT
                class_id,
                NULLIF(TRIM(section_name), '') AS section_name
            FROM public.class_master
            WHERE tenant_id = :tenant_id
              AND record_status = 'Active'
              AND class_id IS NOT NULL
              AND NULLIF(TRIM(section_name), '') IS NOT NULL
        )
        SELECT
            c.class_id,
            c.class_name,
            s.section_name
        FROM active_classes c
        LEFT JOIN active_sections s
          ON s.class_id = c.class_id
        ORDER BY c.class_name, c.class_id, s.section_name;
    """

    result = db.execute(
        text(query),
        {"tenant_id": current_school().tenant_id},
    ).mappings().all()
    return [dict(row) for row in result]




# ===================== UNIFIED EXAM & WEEKLY TEST OPTIONS =====================
@router.get("/exams")
def get_available_exams(db: Session = Depends(get_db)):
    tenant_id = current_school().tenant_id
    query = text("""
        SELECT
            'EXAM'::text AS option_type,
            e.exam_id::bigint AS option_id,
            e.exam_name AS option_name,
            e.exam_type,
            e.academic_year,
           NULL::date AS assessment_date,
            NULL::bigint AS assessment_id,
            NULL::text AS subject
        FROM public.exam_master e
        WHERE e.exam_id IS NOT NULL
          AND e.exam_name IS NOT NULL
          AND TRIM(e.exam_name) <> ''
          AND EXISTS (
              SELECT 1
              FROM public.assessments a
              WHERE a.tenant_id = :tenant_id
                AND a.exam_id = e.exam_id
                AND a.record_status = 'Active'
          )

        UNION ALL

        SELECT
            'ASSESSMENT'::text AS option_type,
            0::bigint AS option_id,
            'Weekly Test'::text AS option_name,
            'CT'::text AS exam_type,
            NULL::text AS academic_year,
            MAX(a.assessment_date) AS assessment_date,
            NULL::bigint AS assessment_id,
            NULL::text AS subject
        FROM public.assessments a
        WHERE a.tenant_id = :tenant_id
          AND a.exam_id IS NULL
          AND a.class_id IS NOT NULL
          AND a.record_status = 'Active'
          AND a.assessment_id IS NOT NULL
          AND EXISTS (
              SELECT 1
              FROM public.class_master c
              WHERE c.tenant_id = a.tenant_id
                AND c.class_id = a.class_id
                AND c.record_status = 'Active'
          )
        HAVING COUNT(*) > 0

        UNION ALL

        -- Every exam type the school has configured, whether or not any
        -- marks exist against it yet.
        --
        -- The two branches above list what a student could already have a
        -- result for, which is the right answer for "whose marks am I
        -- reading" but the wrong one for "which exams does this school
        -- run": a term that has not been assessed yet is invisible, and the
        -- headmaster's list disagreed with the teacher's. Faculty reads
        -- exam_blueprint; this makes both screens read the same catalogue.
        --
        -- numbered is expanded, so a Formative Assessment blueprint
        -- carrying ["FA1".."FA4"] contributes four options rather than one
        -- generic row. That is how a headmaster names the exam they mean.
        SELECT
            'TYPE'::text AS option_type,
            0::bigint AS option_id,
            COALESCE(n.value, b.label) AS option_name,
            COALESCE(n.value, b.exam_type, b.code) AS exam_type,
            NULL::text AS academic_year,
            NULL::date AS assessment_date,
            NULL::bigint AS assessment_id,
            NULL::text AS subject
        FROM public.exam_blueprint b
        LEFT JOIN LATERAL jsonb_array_elements_text(b.numbered) AS n(value) ON true
        WHERE b.is_active IS TRUE
          AND COALESCE(b.record_status, 'Active') = 'Active'
          -- A type already named by a real exam above is not repeated.
          AND NOT EXISTS (
              SELECT 1
              FROM public.exam_master e2
              WHERE e2.tenant_id = :tenant_id
                AND LOWER(TRIM(e2.exam_name)) = LOWER(TRIM(COALESCE(n.value, b.label)))
          )
          -- Nor repeated by the hardcoded 'Weekly Test' row above, which
          -- the second branch emits whenever unlinked assessments exist.
          AND LOWER(TRIM(COALESCE(n.value, b.label))) <> 'weekly test'

        ORDER BY assessment_date DESC NULLS LAST, option_name;
    """)

    rows = db.execute(query, {"tenant_id": tenant_id}).mappings().all()
    return [dict(row) for row in rows]



# ===================== STUDENTS WITH OPTIONAL FILTERS =====================
@router.get("/")
def get_students(
    class_name: str | None = None,
    section: str | None = None,
    status: str = Query(default="all", pattern="^(all|active|inactive)$"),
    db: Session = Depends(get_db)
):
    query = """
        SELECT
            s.student_id,
            s.admission_no,
            s.full_name,
            s.class_id,
            c.class_name,
            c.section_name,
            s.roll_no,
            s.student_phone,
            s.student_email AS email_id,
            s.is_active,
            COALESCE(NULLIF(TRIM(parent.parent_name), ''), '-') AS parent_name,
            COALESCE(NULLIF(TRIM(parent.parent_phone::text), ''), '-') AS parent_phone,
            s.record_status
        FROM student_master s
        LEFT JOIN LATERAL (
            SELECT
                MIN(cm.class_name) AS class_name,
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
            FROM class_master cm
            WHERE cm.tenant_id = s.tenant_id
              AND cm.class_id = s.class_id
              AND cm.record_status = 'Active'
        ) c ON TRUE
        LEFT JOIN LATERAL (
            SELECT p.full_name AS parent_name, p.phone AS parent_phone
            FROM parent_student_map psm
            JOIN parent_master p
              ON p.tenant_id = psm.tenant_id
             AND p.parent_id = psm.parent_id
            WHERE psm.tenant_id = s.tenant_id
              AND psm.student_id = s.student_id
            ORDER BY
                CASE LOWER(COALESCE(psm.relationship_type, ''))
                    WHEN 'parent' THEN 0
                    WHEN 'guardian' THEN 1
                    ELSE 2
                END,
                psm.id,
                p.parent_id
            LIMIT 1
        ) parent ON TRUE
        WHERE s.tenant_id = :tenant_id
          AND (
              :status = 'all'
              OR (:status = 'active' AND s.is_active IS TRUE
                  AND LOWER(BTRIM(COALESCE(s.record_status, 'Active'))) = 'active')
              OR (:status = 'inactive' AND NOT (s.is_active IS TRUE
                  AND LOWER(BTRIM(COALESCE(s.record_status, 'Active'))) = 'active'))
          )
          AND s.full_name IS NOT NULL
          AND TRIM(s.full_name) <> ''
          AND (
              CAST(:class_name AS TEXT) IS NULL
              OR TRIM(c.class_name) = TRIM(:class_name)
          )
          AND (
              CAST(:section AS TEXT) IS NULL
              OR TRIM(
                  c.section_name
              ) = TRIM(:section)
          )
        ORDER BY c.class_name, section_name, s.admission_no;
    """

    result = db.execute(
        text(query),
        {
            "tenant_id": current_school().tenant_id,
            "class_name": class_name,
            "section": section,
            "status": (status or "all").strip().lower()
        }
    ).mappings().all()

    return [dict(row) for row in result]

# ===================== PROGRESS =====================
@router.get("/progress")
def get_progress(db: Session = Depends(get_db)):
    query = """
        SELECT
            sm.marks_id,
            s.student_id,
            s.full_name,
            c.class_name,
            c.section_name,
            sub.subject_name,
            e.exam_name,
            e.exam_type,
            sm.marks_obtained,
            sm.max_marks,
            ROUND(
                (sm.marks_obtained::numeric / NULLIF(sm.max_marks, 0)) * 100,
                2
            ) AS percentage,
            sm.grade,
            sm.remarks,
            sm.record_status
        FROM student_marks sm
        LEFT JOIN student_master s
            ON sm.student_id = s.student_id
        LEFT JOIN class_master c
            ON s.class_id = c.class_id
        LEFT JOIN subject_master sub
            ON sm.subject_id = sub.subject_id
        LEFT JOIN exam_master e
            ON sm.exam_id = e.exam_id
        WHERE sm.record_status = 'Active'
        ORDER BY sm.marks_id;
    """

    result = db.execute(text(query)).mappings().all()
    return [dict(row) for row in result]



# ===================== INDIVIDUAL STUDENT ASSESSMENT REPORT =====================

@router.get("/reports/student/{student_id}")
def get_student_assessment_report(
    student_id: int,
    month: int | None = Query(default=None, ge=1, le=12),
    year: int | None = Query(default=None, ge=2000, le=2100),
    subject: str | None = None,
    exam_id: int | None = Query(default=None, gt=0),
    assessment_id: int | None = Query(default=None, gt=0),
    report_type: str = Query(
        default="ALL",
        pattern="^(ALL|CT|PT)$"
    ),
    db: Session = Depends(get_db),
):
    tenant_id = current_school().tenant_id

    # 1. Verify active student and get class_id
    student = db.execute(
        text("""
            SELECT s.student_id, s.class_id, class_scope.section_name AS section
            FROM public.student_master s
            LEFT JOIN LATERAL (
                SELECT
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
                FROM public.class_master cm
                WHERE cm.tenant_id = s.tenant_id
                  AND cm.class_id = s.class_id
                  AND cm.record_status = 'Active'
            ) class_scope ON TRUE
            WHERE s.tenant_id = :tenant_id
              AND s.student_id = :student_id
              AND s.record_status = 'Active'
              AND s.is_active = TRUE
        """),
        {"tenant_id": tenant_id, "student_id": student_id},
    ).mappings().first()

    if not student:
        raise HTTPException(
            status_code=404,
            detail="Active student not found",
        )

    # 2. Fetch marks from the agreed data-contract tables
    query = text("""
        SELECT
            a.assessment_id,
            a.title AS assessment_name,
            a.assessment_type::text AS assessment_type,
            a.subject,
            a.assessment_date,
            a.class_id,
            a.class_name,
            a.section,
            a.exam_id,
            e.exam_name,
            e.exam_type,
            e.academic_year,
            a.max_marks,

            r.result_id,
            r.student_id,
            r.student_name,
            r.roll_number,
            r.marks_obtained,
            r.percentage,
            r.is_absent,

            CASE
                WHEN a.class_id IS NULL
                     AND a.exam_id IS NULL
                    THEN 'HISTORICAL'
                WHEN a.exam_id IS NULL
                    THEN 'CT'
                ELSE 'EXAM'
            END AS report_category

        FROM public.assessments AS a

        INNER JOIN public.assessment_results AS r
            ON r.assessment_id = a.assessment_id
           AND r.tenant_id = a.tenant_id

        LEFT JOIN public.exam_master AS e
            ON e.exam_id = a.exam_id

        WHERE r.student_id = :student_id
          AND a.tenant_id = :tenant_id
          AND a.record_status = 'Active'
          AND r.record_status = 'Active'
          AND (
              NULLIF(TRIM(a.section), '') IS NULL
              OR (
                  NULLIF(TRIM(:student_section), '') IS NOT NULL
                  AND LOWER(TRIM(a.section)) = LOWER(TRIM(:student_section))
              )
          )

          -- Only the student's current class, plus genuine
          -- historical rows in the unfiltered ALL report.
          AND (
              a.class_id = :student_class_id
              OR (
                  :report_type = 'ALL'
                  AND a.class_id IS NULL
                  AND a.exam_id IS NULL
              )
          )

          -- Filter by assessment date's month and year.
          AND (
              CAST(:month AS INTEGER) IS NULL
              OR EXTRACT(MONTH FROM a.assessment_date) = :month
          )
          AND (
              CAST(:year AS INTEGER) IS NULL
              OR EXTRACT(YEAR FROM a.assessment_date) = :year
          )

          -- Optional subject filter.
          AND (
              CAST(:subject AS TEXT) IS NULL
              OR TRIM(a.subject) = TRIM(:subject)
          )

          -- Exam selection or an explicitly selected assessment.
          -- For the Weekly Test option, send assessment_id=NULL
          -- so all matching CT assessments can be returned.
          AND (
              (
                  CAST(:exam_id AS BIGINT) IS NULL
                  AND CAST(:assessment_id AS BIGINT) IS NULL
              )
              OR (
                  :exam_id IS NOT NULL
                  AND a.exam_id = :exam_id
              )
              OR (
                  :assessment_id IS NOT NULL
                  AND a.assessment_id = :assessment_id
                  AND a.exam_id IS NULL
              )
          )

          -- CT = class-linked assessments with no scheduled exam.
          -- PT = assessments linked to a scheduled exam.
          AND (
              :report_type = 'ALL'
              OR (
                  :report_type = 'CT'
                  AND a.class_id IS NOT NULL
                  AND a.exam_id IS NULL
              )
              OR (
                  :report_type = 'PT'
                  AND a.exam_id IS NOT NULL
              )
          )

        ORDER BY
            a.assessment_date ASC NULLS LAST,
            a.assessment_id ASC,
            r.roll_number ASC
    """)

    rows = db.execute(
        query,
        {
            "tenant_id": tenant_id,
            "student_id": student_id,
            "student_class_id": student["class_id"],
            "student_section": student["section"],
            "month": month,
            "year": year,
            "subject": subject,
            "exam_id": exam_id,
            "assessment_id": assessment_id,
            "report_type": report_type,
        },
    ).mappings().all()

    assessments = [dict(row) for row in rows]

    # 3. Counts for the selected report
    absent_count = sum(
        1 for row in assessments
        if row["is_absent"] is True
    )

    attended_count = sum(
        1 for row in assessments
        if row["is_absent"] is False
    )

    # 4. CT summary: use actual maximum marks, not hardcoded 50.
    # This summary is for the currently filtered assessment rows.
    ct_summary = None

    if report_type == "CT":
        ct_rows = [
            row for row in assessments
            if row["class_id"] is not None
            and row["exam_id"] is None
        ]

        ct_total = sum(
            float(row["marks_obtained"])
            for row in ct_rows
            if row["is_absent"] is not True
            and row["marks_obtained"] is not None
        )

        ct_max = sum(
            float(row["max_marks"] or 0)
            for row in ct_rows
        )

        ct_summary = {
            "ct_total": ct_total,
            "ct_max": ct_max,
            "absent_count": sum(
                1 for row in ct_rows
                if row["is_absent"] is True
            ),
            "percentage": (
                round(ct_total / ct_max * 100, 2)
                if ct_max > 0 else None
            ),
        }

    # 5. Response
    return {
        "student_id": student_id,
        "class_id": student["class_id"],
        "report_type": report_type,
        "filters": {
            "month": month,
            "year": year,
            "subject": subject,
            "exam_id": exam_id,
            "assessment_id": assessment_id,
        },
        "assessment_count": len(assessments),
        "attended_count": attended_count,
        "absent_count": absent_count,
        "ct_summary": ct_summary,
        "assessments": assessments,
    }


# ===================== CONSOLIDATED REPORT SUBJECT OPTIONS =====================

@router.get("/reports/subjects")
def get_consolidated_subjects(
    class_id: int | None = Query(default=None, gt=0),
    db: Session = Depends(get_db),
):
    query = text("""
        SELECT DISTINCT
            sm.subject_id,
            sm.subject_name,
            sm.class_id
        FROM public.subject_master sm
        INNER JOIN public.class_master c
            ON c.tenant_id = sm.tenant_id
           AND c.class_id = sm.class_id
           AND c.record_status = 'Active'
        WHERE sm.tenant_id = :tenant_id
          AND sm.record_status = 'Active'
          AND sm.class_id IS NOT NULL
          AND (CAST(:class_id AS BIGINT) IS NULL OR sm.class_id = :class_id)
        ORDER BY sm.subject_name
    """)

    rows = db.execute(
        query,
        {
            "tenant_id": current_school().tenant_id,
            "class_id": class_id,
        },
    ).mappings().all()

    return [dict(row) for row in rows]


# ===================== CONSOLIDATED REPORTS =====================

@router.get("/reports/consolidated")
def get_consolidated_report(
    view: str = Query(
        default="CLASS",
        pattern="^(CLASS|SECTION|SUBJECT|SCHOOL|TEST)$"
    ),
    report_type: str = Query(
        default="SUMMARY",
        pattern="^(SUMMARY|FAILED|ABSENT)$"
    ),
    month: int | None = Query(default=None, ge=1, le=12),
    year: int | None = Query(default=None, ge=2000, le=2100),
    class_id: int | None = Query(default=None, gt=0),
    section: str | None = None,
    subject: str | None = None,
    assessment_type: str = Query(
        default="ALL",
        pattern="^(ALL|CT|PT)$"
    ),
    assessment_id: int | None = Query(default=None, gt=0),
    pass_percentage: float = Query(default=35, ge=0, le=100),
        output_format: str = Query(
        default="SUMMARY",
        pattern="^(SUMMARY|MATRIX)$",
    ),
    db: Session = Depends(get_db),
):
    # Common filtered dataset for every report.
    base_query = """
        WITH report_data AS (
            SELECT
                s.student_id,
                COALESCE(r.student_name, s.full_name) AS student_name,
                COALESCE(
                    r.roll_number::text,
                    s.roll_no::text,
                    s.admission_no::text
                ) AS roll_number,

                s.class_id,
                COALESCE(
                    NULLIF(TRIM(c.class_name), ''),
                    NULLIF(TRIM(a.class_name), ''),
                    'Unknown'
                ) AS class_name,

                COALESCE(
                    NULLIF(TRIM(c.section_name), ''),
                    NULLIF(TRIM(a.section), ''),
                    'Unknown'
                ) AS section_name,

                COALESCE(NULLIF(TRIM(a.subject), ''), 'Unknown')
                    AS subject,

                a.assessment_id,
                a.title AS assessment_name,
                a.assessment_type::text AS assessment_type,
                a.assessment_date,
                a.exam_id,
                a.max_marks,
                r.marks_obtained,
                r.is_absent,

                CASE
                    WHEN COALESCE(r.is_absent, FALSE) THEN NULL
                    WHEN r.marks_obtained IS NULL
                         OR COALESCE(a.max_marks, 0) <= 0 THEN NULL
                    ELSE ROUND(
                        r.marks_obtained::numeric
                        / NULLIF(a.max_marks, 0) * 100,
                        2
                    )
                END AS calculated_percentage

            FROM public.assessments a

            INNER JOIN public.assessment_results r
                ON r.tenant_id = a.tenant_id
               AND r.assessment_id = a.assessment_id

            INNER JOIN public.student_master s
                ON s.tenant_id = r.tenant_id
               AND s.student_id = r.student_id

            LEFT JOIN LATERAL (
                SELECT
                    MIN(cm.class_name) AS class_name,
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
                FROM public.class_master cm
                WHERE cm.tenant_id = s.tenant_id
                  AND cm.class_id = s.class_id
                  AND cm.record_status = 'Active'
            ) c ON TRUE

            WHERE a.tenant_id = :tenant_id
              AND a.record_status = 'Active'
              AND r.record_status = 'Active'
              AND s.record_status = 'Active'
              AND s.is_active = TRUE
              AND (
                  a.class_id = s.class_id
                  OR (a.class_id IS NULL AND a.exam_id IS NULL)
              )
              AND (
                  NULLIF(TRIM(a.section), '') IS NULL
                  OR (
                      c.section_name IS NOT NULL
                      AND LOWER(TRIM(a.section)) = LOWER(TRIM(c.section_name))
                  )
              )

              AND (
                  CAST(:month AS INTEGER) IS NULL
                  OR EXTRACT(MONTH FROM a.assessment_date) = :month
              )
              AND (
                  CAST(:year AS INTEGER) IS NULL
                  OR EXTRACT(YEAR FROM a.assessment_date) = :year
              )
              AND (CAST(:class_id AS BIGINT) IS NULL OR s.class_id = :class_id)
              AND (
                  CAST(:section AS TEXT) IS NULL
                  OR TRIM(
                      COALESCE(
                          NULLIF(TRIM(c.section_name), ''),
                          'Unknown'
                      )
                  ) = TRIM(:section)
              )
              AND (
                  CAST(:subject AS TEXT) IS NULL
                  OR TRIM(a.subject) = TRIM(:subject)
              )
              AND (
                  CAST(:assessment_id AS BIGINT) IS NULL
                  OR a.assessment_id = :assessment_id
              )
              AND (
                  :assessment_type = 'ALL'
                  OR (
                      :assessment_type = 'CT'
                      AND a.exam_id IS NULL
                      AND a.class_id IS NOT NULL
                  )
                  OR (
                      :assessment_type = 'PT'
                      AND a.exam_id IS NOT NULL
                  )
              )
        )
    """

    params = {
        "tenant_id": current_school().tenant_id,
        "month": month,
        "year": year,
        "class_id": class_id,
        "section": section,
        "subject": subject,
        "assessment_id": assessment_id,
        "assessment_type": assessment_type,
    }
    # Student-wise consolidated matrix report.
    if output_format == "MATRIX":
        if class_id is None:
            raise HTTPException(
                status_code=400,
                detail="class_id is required for MATRIX reports",
            )

        # Include every active student, including students with no valid marks.
        students_query = text("""
            SELECT
                s.student_id,
                s.full_name AS student_name,
                COALESCE(
                    NULLIF(TRIM(s.roll_no::text), ''),
                    NULLIF(TRIM(s.admission_no::text), ''),
                    s.student_id::text
                ) AS roll_number,
                c.section_name
            FROM public.student_master s
            LEFT JOIN LATERAL (
                SELECT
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
                FROM public.class_master cm
                WHERE cm.tenant_id = s.tenant_id
                  AND cm.class_id = s.class_id
                  AND cm.record_status = 'Active'
            ) c ON TRUE
            WHERE s.tenant_id = :tenant_id
              AND s.record_status = 'Active'
              AND s.is_active = TRUE
              AND s.class_id = :class_id
              AND EXISTS (
                  SELECT 1
                  FROM public.class_master active_class
                  WHERE active_class.tenant_id = s.tenant_id
                    AND active_class.class_id = s.class_id
                    AND active_class.record_status = 'Active'
                    AND NULLIF(TRIM(active_class.class_name), '') IS NOT NULL
              )
              AND (
                    CAST(:section AS TEXT) IS NULL
                    OR LOWER(TRIM(c.section_name)) = LOWER(TRIM(:section))
              )
            ORDER BY
                s.full_name,
                s.student_id
        """)

        students = db.execute(
            students_query,
            {
                "tenant_id": params["tenant_id"],
                "class_id": class_id,
                "section": section,
            },
        ).mappings().all()

        # Reuse the existing filtered assessment data.
        matrix_query = text(
            base_query
            + """
            SELECT *
            FROM report_data
            ORDER BY assessment_date, assessment_id, roll_number
            """
        )

        matrix_rows = db.execute(
            matrix_query,
            params,
        ).mappings().all()

        student_results = {
            student["student_id"]: {
                "student_id": student["student_id"],
                "student_name": student["student_name"],
                "roll_number": student["roll_number"],
                "section": student["section_name"],
                "assessment_records": [],
            }
            for student in students
        }

        subject_names = {}
        for row in matrix_rows:
            student_result = student_results.get(row["student_id"])
            if (
                student_result is None
                or row["is_absent"] is True
                or row["marks_obtained"] is None
            ):
                continue

            marks = float(row["marks_obtained"])
            maximum = float(row["max_marks"] or 0)
            if maximum <= 0:
                continue

            subject_name = str(row["subject"] or "").strip() or "Unknown"
            subject_key = subject_name.casefold()
            subject_names.setdefault(subject_key, subject_name)
            student_result["assessment_records"].append({
                "assessment_id": row["assessment_id"],
                "assessment_name": row["assessment_name"],
                "assessment_type": row["assessment_type"],
                "assessment_date": row["assessment_date"],
                "subject": subject_name,
                "marks_obtained": marks,
                "max_marks": maximum,
                "percentage": round(marks / maximum * 100, 2),
            })

        results = []
        for student_result in student_results.values():
            records = student_result["assessment_records"]
            total_obtained = sum(record["marks_obtained"] for record in records)
            total_maximum = sum(record["max_marks"] for record in records)
            subject_groups = {}

            for record in records:
                subject_key = record["subject"].casefold()
                subject_group = subject_groups.setdefault(
                    subject_key,
                    {
                        "subject_name": subject_names[subject_key],
                        "obtained": 0.0,
                        "max_marks": 0.0,
                        "assessment_ids": [],
                        "passed": 0,
                        "failed": 0,
                    },
                )
                subject_group["obtained"] += record["marks_obtained"]
                subject_group["max_marks"] += record["max_marks"]
                subject_group["assessment_ids"].append(record["assessment_id"])
                if record["percentage"] >= 35:
                    subject_group["passed"] += 1
                else:
                    subject_group["failed"] += 1

            subjects = {}
            for subject_group in subject_groups.values():
                obtained = round(subject_group["obtained"], 2)
                maximum = round(subject_group["max_marks"], 2)
                subjects[subject_group["subject_name"]] = {
                    "obtained": obtained,
                    "max_marks": maximum,
                    "display": f"{obtained:g}/{maximum:g}",
                    "percentage": round(obtained / maximum * 100, 2),
                    "assessment_count": len(subject_group["assessment_ids"]),
                    "assessment_ids": subject_group["assessment_ids"],
                    "passed": subject_group["passed"],
                    "failed": subject_group["failed"],
                }

            student_result.update({
                "subjects": subjects,
                "has_data": bool(records),
                "assessment_count": len(records),
                "total_obtained": round(total_obtained, 2) if records else None,
                "total_max_marks": round(total_maximum, 2) if records else None,
                "total_display": (
                    f"{total_obtained:g}/{total_maximum:g}" if records else None
                ),
                "percentage": (
                    round(total_obtained / total_maximum * 100, 2)
                    if total_maximum > 0 else None
                ),
                "rank": None,
            })
            results.append(student_result)

        results.sort(
            key=lambda item: (
                item["percentage"] is not None,
                item["percentage"] if item["percentage"] is not None else -1,
                item["student_name"] or "",
            ),
            reverse=True,
        )
        subjects = sorted(subject_names.values(), key=str.casefold)

        return {
            "view": view,
            "report_type": "MATRIX",
            "filters": {
                "month": month,
                "year": year,
                "class_id": class_id,
                "section": section,
                "assessment_type": assessment_type,
            },
            "subjects": subjects,
            "count": len(results),
            "results": results,
        }
    # Failed and absent student lists.
    if report_type in ("FAILED", "ABSENT"):
        if report_type == "ABSENT":
            condition = "is_absent IS TRUE"
        else:
            condition = """
                is_absent IS NOT TRUE
                AND calculated_percentage IS NOT NULL
                AND calculated_percentage < :pass_percentage
            """

        params["pass_percentage"] = pass_percentage

        query = text(
            base_query
            + f"""
            SELECT *
            FROM report_data
            WHERE {condition}
            ORDER BY class_name, section_name, roll_number,
                     assessment_date, assessment_id
            """
        )

        rows = db.execute(query, params).mappings().all()

        return {
            "view": view,
            "report_type": report_type,
            "filters": {
                "month": month,
                "year": year,
                "class_id": class_id,
                "section": section,
                "subject": subject,
                "assessment_type": assessment_type,
                "assessment_id": assessment_id,
                "pass_percentage": (
                    pass_percentage if report_type == "FAILED" else None
                ),
            },
            "count": len(rows),
            "results": [dict(row) for row in rows],
        }

      # Simple consolidated summary
    grouping = {
        "CLASS": ("class_name", "class_name"),
        "SECTION": (
            "class_name, section_name",
            "class_name, section_name",
        ),
        "SUBJECT": (
            "class_name, section_name, subject",
            "class_name, section_name, subject",
        ),
        "SCHOOL": (
            "class_name, section_name, subject",
            "class_name, section_name, subject",
        ),
        "TEST": (
            "class_name, section_name, subject, "
            "assessment_id, assessment_name, assessment_date",
            "class_name, section_name, subject, "
            "assessment_date, assessment_id",
        ),
    }

    group_columns, order_columns = grouping[view]

    select_group = f"{group_columns}," if group_columns else ""
    group_by = f"GROUP BY {group_columns}" if group_columns else ""
    order_by = f"ORDER BY {order_columns}" if order_columns else ""

    query = text(
        base_query
        + f"""
        SELECT
            {select_group}
            COUNT(DISTINCT assessment_id) AS tests_conducted,
            COUNT(*) FILTER (
                WHERE is_absent IS FALSE
            ) AS attended_count,
            COUNT(*) FILTER (
                WHERE is_absent IS TRUE
            ) AS absent_count,
            ROUND(AVG(calculated_percentage), 2)
                AS average_percentage
        FROM report_data
        {group_by}
        {order_by}
        """
    )

    rows = db.execute(query, params).mappings().all()

    test_results = []

    if view == "SUBJECT":
        test_query = text(
            base_query
            + """
            SELECT
                class_name,
                section_name,
                subject,
                assessment_id,
                assessment_name,
                assessment_date,
                COUNT(*) FILTER (
                    WHERE is_absent IS FALSE
                ) AS attended_count,
                COUNT(*) FILTER (
                    WHERE is_absent IS TRUE
                ) AS absent_count,
                ROUND(AVG(calculated_percentage), 2)
                    AS average_percentage
            FROM report_data
            GROUP BY
                class_name,
                section_name,
                subject,
                assessment_id,
                assessment_name,
                assessment_date
            ORDER BY
                class_name,
                section_name,
                subject,
                assessment_date NULLS LAST,
                assessment_id
            """
        )

        test_results = [
            dict(row)
            for row in db.execute(
                test_query, params
            ).mappings().all()
        ]

    return {
        "view": view,
        "report_type": "SUMMARY",
        "filters": {
            "month": month,
            "year": year,
            "class_id": class_id,
            "section": section,
            "subject": subject,
            "assessment_type": assessment_type,
            "assessment_id": assessment_id,
        },
        "count": len(rows),
        "results": [dict(row) for row in rows],
        "test_results": test_results,
    }
# ===================== STUDENT DETAILS =====================
@router.get("/{student_id}")
def get_student_details(
    student_id: int,
    db: Session = Depends(get_db)
):
    tenant_id = current_school().tenant_id
    student_query = """
        SELECT
            s.student_id,
            s.admission_no,
            s.full_name,
            s.class_id,
            c.class_name,
            c.section_name,
            s.roll_no,
            s.student_phone,
            s.student_email AS email_id,
            s.record_status
        FROM student_master s
        LEFT JOIN LATERAL (
            SELECT
                MIN(cm.class_name) AS class_name,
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
            FROM class_master cm
            WHERE cm.tenant_id = s.tenant_id
              AND cm.class_id = s.class_id
              AND cm.record_status = 'Active'
        ) c ON TRUE
        WHERE s.tenant_id = :tenant_id
          AND s.student_id = :student_id
          AND s.record_status = 'Active'
          AND s.is_active = TRUE;
    """

    student = db.execute(
        text(student_query),
        {
            "tenant_id": tenant_id,
            "student_id": student_id,
        }
    ).mappings().first()

    if not student:
        return {"message": "Student not found"}

    parent_query = """
        SELECT
            spm.id,
            spm.relationship_type,
            p.parent_id,
            p.full_name,
            p.phone,
            p.email
        FROM parent_student_map spm
        LEFT JOIN parent_master p
            ON spm.tenant_id = p.tenant_id
           AND spm.parent_id = p.parent_id
        WHERE spm.tenant_id = :tenant_id
          AND spm.student_id = :student_id
        ORDER BY
            CASE LOWER(COALESCE(spm.relationship_type, ''))
                WHEN 'parent' THEN 0
                WHEN 'guardian' THEN 1
                ELSE 2
            END,
            spm.id,
            p.parent_id;
    """

    parents = db.execute(
        text(parent_query),
        {
            "tenant_id": tenant_id,
            "student_id": student_id,
        }
    ).mappings().all()

    return {
        "student": dict(student),
        "parents": [dict(parent) for parent in parents]
    }

@router.patch("/{student_id}/status")
def update_student_status(student_id: int, payload: dict, db: Session = Depends(get_db)):
    tenant_id = current_school().tenant_id
    is_active = bool(payload.get("is_active"))
    status = "Active" if is_active else "Inactive"

    result = db.execute(text("""
        UPDATE public.student_master
        SET is_active = :is_active,
            record_status = :record_status
        WHERE tenant_id = :tenant_id
          AND student_id = :student_id
    """), {
        "is_active": is_active,
        "record_status": status,
        "tenant_id": tenant_id,
        "student_id": student_id,
    })
    if result.rowcount == 0:
        raise HTTPException(status_code=404, detail="Student not found for this school")
    db.commit()
    return {"success": True, "student_id": student_id, "is_active": is_active, "record_status": status}
