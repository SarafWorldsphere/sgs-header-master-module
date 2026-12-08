from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, field_validator
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.database import get_db

router = APIRouter()


class StatusChange(BaseModel):
    status: str

    @field_validator("status")
    @classmethod
    def validate_status(cls, value: str) -> str:
        normalized = value.strip().lower()
        if normalized not in {"active", "inactive"}:
            raise ValueError("status must be Active or Inactive")
        return normalized.capitalize()


def _status_filter(status: str) -> str:
    normalized = status.strip().lower()
    if normalized not in {"all", "active", "inactive"}:
        raise HTTPException(status_code=400, detail="Invalid status filter")
    return normalized


@router.get("/students")
def list_students(
    status: str = Query("all"),
    search: str | None = Query(None),
    class_id: int | None = Query(None),
    section: str | None = Query(None),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    selected = _status_filter(status)
    params = {
        "status": selected,
        "search": search.strip() if search and search.strip() else None,
        "class_id": class_id,
        "section": section.strip() if section and section.strip() else None,
    }
    base_select = """
        SELECT
            s.student_id,
            s.admission_no,
            s.full_name,
            s.class_id,
            c.class_name,
            COALESCE(NULLIF(TRIM(s.section), ''), c.section_name) AS section_name,
            s.roll_no,
            s.student_phone,
            s.student_email AS email_id,
            s.record_status,
            CASE WHEN LOWER(BTRIM(COALESCE(s.record_status, ''))) = 'active'
                 THEN 'Active' ELSE 'Inactive' END AS status
        FROM public.sgs_student_master s
        LEFT JOIN public.sgs_class_master c ON c.class_id = s.class_id
    """
    where_sql = """
        WHERE NULLIF(TRIM(s.full_name), '') IS NOT NULL
          AND (
              :status = 'all'
              OR (:status = 'active' AND LOWER(BTRIM(COALESCE(s.record_status, ''))) = 'active')
              OR (:status = 'inactive' AND LOWER(BTRIM(COALESCE(s.record_status, ''))) <> 'active')
          )
          AND (
              CAST(:search AS TEXT) IS NULL
              OR s.full_name ILIKE '%' || :search || '%'
              OR s.admission_no ILIKE '%' || :search || '%'
              OR CAST(s.roll_no AS TEXT) ILIKE '%' || :search || '%'
              OR c.class_name ILIKE '%' || :search || '%'
              OR COALESCE(NULLIF(TRIM(s.section), ''), c.section_name) ILIKE '%' || :search || '%'
              OR s.student_phone ILIKE '%' || :search || '%'
              OR s.student_email ILIKE '%' || :search || '%'
          )
          AND (CAST(:class_id AS BIGINT) IS NULL OR s.class_id = :class_id)
          AND (
              CAST(:section AS TEXT) IS NULL
              OR COALESCE(NULLIF(TRIM(s.section), ''), c.section_name) = :section
          )
    """
    total = db.execute(
        text(f"SELECT COUNT(*) FROM ({base_select} {where_sql}) filtered"),
        params,
    ).scalar_one()
    rows = db.execute(
        text(f"{base_select} {where_sql} ORDER BY s.full_name, s.student_id LIMIT :limit OFFSET :offset"),
        {**params, "limit": limit, "offset": offset},
    ).mappings().all()
    return {"items": [dict(row) for row in rows], "total": total, "limit": limit, "offset": offset}


@router.patch("/students/{student_id}/status")
def update_student_status(
    student_id: int,
    payload: StatusChange,
    db: Session = Depends(get_db),
):
    row = db.execute(text("""
        UPDATE public.sgs_student_master
        SET record_status = :status
        WHERE student_id = :student_id
        RETURNING student_id, record_status
    """), {"student_id": student_id, "status": payload.status}).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Student not found")
    db.commit()
    return {"success": True, "student_id": row["student_id"], "status": row["record_status"]}


@router.get("/teachers")
def list_teachers(
    status: str = Query("all"),
    teacher_type: str = Query("all", pattern="^(all|class|subject)$"),
    subject: str | None = Query(None),
    search: str | None = Query(None),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    selected = _status_filter(status)
    params = {
        "status": selected,
        "teacher_type": teacher_type,
        "subject": subject.strip() if subject else None,
        "search": search.strip() if search and search.strip() else None,
    }
    base_select = """
        SELECT
            t.teacher_id,
            t.full_name,
            t.role,
            t.subject_name,
            t.phone,
            t.is_active,
            t.record_status,
            CASE WHEN t.is_active IS TRUE
                       AND LOWER(BTRIM(COALESCE(t.record_status, 'Active'))) = 'active'
                 THEN 'Active' ELSE 'Inactive' END AS status,
            COALESCE((
                SELECT json_agg(json_build_object(
                    'class_id', m.class_id,
                    'class_name', cm.class_name,
                    'section', m.section,
                    'subject_name', m.subject_name,
                    'is_class_teacher', m.is_class_teacher
                ) ORDER BY m.class_id, m.section, m.subject_name)
                FROM public.sgs_teacher_class_map m
                LEFT JOIN public.sgs_class_master cm ON cm.class_id = m.class_id
                WHERE m.teacher_id = t.teacher_id AND m.record_status = 'Active'
            ), '[]'::json) AS assignments
        FROM public.sgs_teacher_master t
    """
    where_sql = """
        WHERE (
            :status = 'all'
            OR (:status = 'active' AND t.is_active IS TRUE
                AND LOWER(BTRIM(COALESCE(t.record_status, 'Active'))) = 'active')
            OR (:status = 'inactive' AND NOT (t.is_active IS TRUE
                AND LOWER(BTRIM(COALESCE(t.record_status, 'Active'))) = 'active'))
        )
        AND (
            :teacher_type = 'all'
            OR (:teacher_type = 'class' AND EXISTS (
                SELECT 1 FROM public.sgs_teacher_class_map tm
                WHERE tm.teacher_id = t.teacher_id AND tm.record_status = 'Active'
                  AND tm.is_class_teacher IS TRUE
            ))
            OR (:teacher_type = 'subject' AND EXISTS (
                SELECT 1 FROM public.sgs_teacher_class_map tm
                WHERE tm.teacher_id = t.teacher_id AND tm.record_status = 'Active'
                  AND tm.is_class_teacher IS FALSE
                  AND (CAST(:subject AS TEXT) IS NULL OR LOWER(TRIM(tm.subject_name)) = LOWER(TRIM(CAST(:subject AS TEXT))))
            ))
        )
        AND (
            CAST(:search AS TEXT) IS NULL
            OR t.full_name ILIKE '%' || :search || '%'
            OR t.role ILIKE '%' || :search || '%'
            OR CAST(t.phone AS TEXT) ILIKE '%' || :search || '%'
            OR EXISTS (
                SELECT 1
                FROM public.sgs_teacher_class_map sm
                LEFT JOIN public.sgs_class_master scm ON scm.class_id = sm.class_id
                WHERE sm.teacher_id = t.teacher_id
                  AND sm.record_status = 'Active'
                  AND (
                      scm.class_name ILIKE '%' || :search || '%'
                      OR sm.section ILIKE '%' || :search || '%'
                      OR sm.subject_name ILIKE '%' || :search || '%'
                  )
            )
        )
    """
    total = db.execute(
        text(f"SELECT COUNT(*) FROM ({base_select} {where_sql}) filtered"),
        params,
    ).scalar_one()
    rows = db.execute(
        text(f"{base_select} {where_sql} ORDER BY t.full_name, t.teacher_id LIMIT :limit OFFSET :offset"),
        {**params, "limit": limit, "offset": offset},
    ).mappings().all()
    return {"items": [dict(row) for row in rows], "total": total, "limit": limit, "offset": offset}


@router.patch("/teachers/{teacher_id}/status")
def update_teacher_status(
    teacher_id: int,
    payload: StatusChange,
    db: Session = Depends(get_db),
):
    is_active = payload.status == "Active"
    row = db.execute(text("""
        UPDATE public.sgs_teacher_master
        SET is_active = :is_active, record_status = :status
        WHERE teacher_id = :teacher_id
        RETURNING teacher_id, is_active, record_status
    """), {"teacher_id": teacher_id, "is_active": is_active, "status": payload.status}).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Teacher not found")
    db.commit()
    return {"success": True, "teacher_id": row["teacher_id"], "status": "Active" if row["is_active"] else "Inactive"}


@router.get("/other-users")
def list_other_users(
    role_group: str = Query(..., pattern="^(admin|headmaster)$"),
    status: str = Query("all"),
    search: str | None = Query(None),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    selected = _status_filter(status)
    params = {
        "role_group": role_group,
        "status": selected,
        "search": search.strip() if search and search.strip() else None,
    }
    base_select = """
        SELECT
            u.user_id,
            u.full_name,
            r.role_name,
            u.email_id,
            u.mobile_no AS mobile_number,
            u.is_active,
            u.record_status,
            CASE WHEN u.is_active IS TRUE
                       AND LOWER(BTRIM(COALESCE(u.record_status, 'Active'))) = 'active'
                 THEN 'Active' ELSE 'Inactive' END AS status
        FROM public.sgs_users_masters u
        JOIN public.sgs_role_response r ON r.role_id = u.role_id
    """
    where_sql = """
        WHERE (
            (:role_group = 'headmaster' AND LOWER(BTRIM(r.role_name)) = 'headmaster')
            OR (:role_group = 'admin' AND LOWER(BTRIM(r.role_name)) LIKE '%admin%'
                AND LOWER(BTRIM(r.role_name)) <> 'headmaster')
        )
        AND (
            :status = 'all'
            OR (:status = 'active' AND u.is_active IS TRUE
                AND LOWER(BTRIM(COALESCE(u.record_status, 'Active'))) = 'active')
            OR (:status = 'inactive' AND NOT (u.is_active IS TRUE
                AND LOWER(BTRIM(COALESCE(u.record_status, 'Active'))) = 'active'))
        )
        AND (
            CAST(:search AS TEXT) IS NULL
            OR u.full_name ILIKE '%' || :search || '%'
            OR CAST(u.user_id AS TEXT) ILIKE '%' || :search || '%'
            OR r.role_name ILIKE '%' || :search || '%'
            OR u.email_id ILIKE '%' || :search || '%'
            OR u.mobile_no ILIKE '%' || :search || '%'
        )
    """
    total = db.execute(
        text(f"SELECT COUNT(*) FROM ({base_select} {where_sql}) filtered"),
        params,
    ).scalar_one()
    rows = db.execute(
        text(f"{base_select} {where_sql} ORDER BY u.full_name, u.user_id LIMIT :limit OFFSET :offset"),
        {**params, "limit": limit, "offset": offset},
    ).mappings().all()
    return {"items": [dict(row) for row in rows], "total": total, "limit": limit, "offset": offset}


@router.patch("/other-users/{user_id}/status")
def update_other_user_status(
    user_id: int,
    payload: StatusChange,
    db: Session = Depends(get_db),
):
    is_active = payload.status == "Active"
    row = db.execute(text("""
        UPDATE public.sgs_users_masters
        SET is_active = :is_active, record_status = :status
        WHERE user_id = :user_id
        RETURNING user_id, is_active, record_status
    """), {"user_id": user_id, "is_active": is_active, "status": payload.status}).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="User not found")
    db.commit()
    return {"success": True, "user_id": row["user_id"], "status": "Active" if row["is_active"] else "Inactive"}
