from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import text
from app.database import get_db
from saraswati_tenant.context import current_school

router = APIRouter()


# ==========================================
# GET SUBJECTS FOR SUBJECT TEACHER FILTER
# ==========================================
@router.get("/subjects")
def get_teacher_subjects(db: Session = Depends(get_db)):
    query = """
        SELECT DISTINCT TRIM(sm.subject_name) AS subject_name
        FROM public.subject_master sm
        WHERE sm.tenant_id = :tenant_id
          AND sm.record_status = 'Active'
          AND sm.subject_name IS NOT NULL
          AND TRIM(sm.subject_name) <> ''
          AND EXISTS (
              SELECT 1
              FROM public.class_master c
              WHERE c.tenant_id = sm.tenant_id
                AND c.class_id = sm.class_id
                AND c.record_status = 'Active'
          )
        ORDER BY subject_name;
    """

    result = db.execute(
        text(query),
        {"tenant_id": current_school().tenant_id},
    ).mappings().all()
    return [dict(row) for row in result]


# ==========================================
# GET TEACHERS WITH FILTERS AND ASSIGNMENTS
# ==========================================
@router.get("/")
def get_teachers(
    teacher_type: str = Query(
        default="all",
        pattern="^(all|class|subject)$"
    ),
    subject: str | None = Query(default=None),
    status: str = Query(default="all", pattern="^(all|active|inactive)$"),
    db: Session = Depends(get_db),
):
    query = """
        SELECT
            t.teacher_id,
            t.tenant_id,
            t.full_name,
            t.subject_name,
            t.class_id,
            t.section_1,
            t.section_2,
            t.role,
            t.email_id,
            t.phone,
            t.is_active,

            COALESCE(a.class_count, 0) AS class_count,
            COALESCE(a.section_count, 0) AS section_count,
            COALESCE(a.subject_count, 0) AS subject_count,
            COALESCE(a.is_class_teacher, FALSE) AS is_class_teacher,
            COALESCE(a.assignments, '[]'::json) AS assignments

        FROM public.teacher_master t

        LEFT JOIN LATERAL (
            SELECT
                COUNT(DISTINCT m.class_id) AS class_count,

                COUNT(
                    DISTINCT (m.class_id, cm.section_name)
                ) AS section_count,

                COUNT(
                    DISTINCT LOWER(TRIM(m.subject_name))
                ) AS subject_count,

                BOOL_OR(m.is_class_teacher) AS is_class_teacher,

                JSON_AGG(
                    JSON_BUILD_OBJECT(
                        'assignment_id', m.assignment_id,
                        'class_id', m.class_id,
                        'class_name', cm.class_name,
                        'section', cm.section_name,
                        'subject_name', m.subject_name,
                        'is_class_teacher', m.is_class_teacher,
                        'is_active', TRUE
                    )
                    ORDER BY
                        m.class_id,
                        cm.section_name,
                        m.subject_name
                ) AS assignments

            FROM (
                SELECT
                    m.tenant_id,
                    m.teacher_id,
                    m.class_id,
                    MIN(m.assignment_id) AS assignment_id,
                    MIN(TRIM(m.subject_name)) AS subject_name,
                    BOOL_OR(m.is_class_teacher) AS is_class_teacher
                FROM public.teacher_class_subject_map m
                WHERE m.tenant_id = t.tenant_id
                  AND m.teacher_id = t.teacher_id
                  AND m.is_active = TRUE
                  AND EXISTS (
                      SELECT 1
                      FROM public.subject_master active_subject
                      WHERE active_subject.tenant_id = m.tenant_id
                        AND active_subject.class_id = m.class_id
                        AND LOWER(TRIM(active_subject.subject_name)) =
                            LOWER(TRIM(m.subject_name))
                        AND active_subject.record_status = 'Active'
                  )
                GROUP BY
                    m.tenant_id,
                    m.teacher_id,
                    m.class_id,
                    LOWER(TRIM(m.subject_name)),
                    m.is_class_teacher
            ) m

            JOIN (
                SELECT DISTINCT
                    cm.tenant_id,
                    cm.class_id,
                    cm.class_name,
                    cm.section_name
                FROM public.class_master cm
                WHERE cm.record_status = 'Active'
                  AND cm.class_id IS NOT NULL
                  AND NULLIF(TRIM(cm.class_name), '') IS NOT NULL
            ) cm
              ON cm.tenant_id = m.tenant_id
             AND cm.class_id = m.class_id
        ) a ON TRUE

        WHERE t.tenant_id = :tenant_id
          AND (
              :status = 'all'
              OR (:status = 'active' AND t.is_active IS TRUE)
              OR (:status = 'inactive' AND t.is_active IS NOT TRUE)
          )
          AND (
              :teacher_type = 'all'

              OR (
                  :teacher_type = 'class'
                  AND COALESCE(a.is_class_teacher, FALSE) = TRUE
              )

              OR (
                  :teacher_type = 'subject'
                  AND EXISTS (
                      SELECT 1
                      FROM public.teacher_class_subject_map sm
                      JOIN public.subject_master active_subject
                        ON active_subject.tenant_id = sm.tenant_id
                       AND active_subject.class_id = sm.class_id
                       AND LOWER(TRIM(active_subject.subject_name)) =
                           LOWER(TRIM(sm.subject_name))
                       AND active_subject.record_status = 'Active'
                      JOIN public.class_master active_class
                        ON active_class.tenant_id = sm.tenant_id
                       AND active_class.class_id = sm.class_id
                       AND active_class.record_status = 'Active'
                      WHERE sm.tenant_id = t.tenant_id
                        AND sm.teacher_id = t.teacher_id
                        AND sm.is_active = TRUE
                        AND sm.is_class_teacher = FALSE
                        AND (
                            CAST(:subject AS TEXT) IS NULL
                            OR LOWER(TRIM(sm.subject_name))
                               = LOWER(TRIM(:subject))
                        )
                  )
              )
          )

        ORDER BY t.teacher_id;
    """

    result = db.execute(
        text(query),
        {
            "tenant_id": current_school().tenant_id,
            "teacher_type": teacher_type,
            "subject": subject.strip() if subject else None,
            "status": (status or "all").strip().lower(),
        },
    ).mappings().all()

    return [dict(row) for row in result]

@router.patch("/{teacher_id}/status")
def update_teacher_status(teacher_id: int, payload: dict, db: Session = Depends(get_db)):
    tenant_id = current_school().tenant_id
    is_active = bool(payload.get("is_active"))

    result = db.execute(text("""
        UPDATE public.teacher_master
        SET is_active = :is_active
        WHERE tenant_id = :tenant_id
          AND teacher_id = :teacher_id
    """), {
        "is_active": is_active,
        "tenant_id": tenant_id,
        "teacher_id": teacher_id,
    })
    if result.rowcount == 0:
        raise HTTPException(status_code=404, detail="Teacher not found for this school")
    db.commit()
    return {"success": True, "teacher_id": teacher_id, "is_active": is_active}
