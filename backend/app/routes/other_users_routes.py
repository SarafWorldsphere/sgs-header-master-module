from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, field_validator
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.database import get_db
from saraswati_tenant.context import current_school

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


@router.get("/other-users")
def list_other_users(
    role_group: str = Query(...),
    status: str = Query("all"),
    search: str | None = Query(None),
    db: Session = Depends(get_db),
):
    role_group = role_group.strip().lower()
    status = status.strip().lower()

    if role_group not in {"admin", "headmaster"}:
        raise HTTPException(status_code=400, detail="Invalid role group")

    if status not in {"all", "active", "inactive"}:
        raise HTTPException(status_code=400, detail="Invalid status filter")

    search = search.strip() if search and search.strip() else None

    base_query = """
        SELECT
            u.user_id,
            u.full_name,
            COALESCE(
                NULLIF(BTRIM(u.role), ''),
                NULLIF(BTRIM(r.role_name), ''),
                ''
            ) AS role_name,
            u.email_id,
            u.mobile_no AS mobile_number,
            u.is_active,
            u.record_status,
            CASE
                WHEN u.is_active IS TRUE
                 AND LOWER(BTRIM(COALESCE(u.record_status, 'Active'))) = 'active'
                THEN 'Active'
                ELSE 'Inactive'
            END AS status
        FROM public.users_masters u
        LEFT JOIN public.role_response r
            ON r.tenant_id = u.tenant_id
           AND r.role_id = u.role_id
    """

    where_query = """
        WHERE u.tenant_id = :tenant_id
          AND (
            (
                :role_group = 'headmaster'
                AND LOWER(BTRIM(COALESCE(
                    NULLIF(u.role, ''),
                    r.role_name,
                    ''
                ))) = 'headmaster'
            )
            OR
            (
                :role_group = 'admin'
                AND LOWER(BTRIM(COALESCE(
                    NULLIF(u.role, ''),
                    r.role_name,
                    ''
                ))) LIKE '%admin%'
            )
        )
        AND (
            :status = 'all'
            OR (
                :status = 'active'
                AND u.is_active IS TRUE
                AND LOWER(BTRIM(COALESCE(u.record_status, 'Active'))) = 'active'
            )
            OR (
                :status = 'inactive'
                AND NOT (
                    u.is_active IS TRUE
                    AND LOWER(BTRIM(COALESCE(u.record_status, 'Active'))) = 'active'
                )
            )
        )
        AND (
            CAST(:search AS TEXT) IS NULL
            OR u.full_name ILIKE '%' || :search || '%'
            OR CAST(u.user_id AS TEXT) ILIKE '%' || :search || '%'
            OR u.email_id ILIKE '%' || :search || '%'
            OR u.mobile_no ILIKE '%' || :search || '%'
            OR COALESCE(u.role, r.role_name, '') ILIKE '%' || :search || '%'
        )
    """

    params = {
        "tenant_id": current_school().tenant_id,
        "role_group": role_group,
        "status": status,
        "search": search,
    }

    total = db.execute(
        text(f"""
            SELECT COUNT(*)
            FROM ({base_query} {where_query}) filtered
        """),
        params,
    ).scalar_one()

    rows = db.execute(
        text(f"""
            {base_query}
            {where_query}
            ORDER BY u.full_name NULLS LAST, u.user_id
        """),
        params,
    ).mappings().all()

    return {
        "success": True,
        "items": [dict(row) for row in rows],
        "total": total,
    }


@router.patch("/other-users/{user_id}/status")
def update_other_user_status(
    user_id: int,
    payload: StatusChange,
    db: Session = Depends(get_db),
):
    is_active = payload.status == "Active"

    row = db.execute(
        text("""
            UPDATE public.users_masters
            SET
                is_active = :is_active,
                record_status = :status,
                modified_datetime = NOW()
            WHERE user_id = :user_id
              AND tenant_id = :tenant_id
            RETURNING user_id, is_active, record_status
        """),
        {
            "user_id": user_id,
            "tenant_id": current_school().tenant_id,
            "is_active": is_active,
            "status": payload.status,
        },
    ).mappings().first()

    if not row:
        raise HTTPException(status_code=404, detail="User not found")

    db.commit()

    return {
        "success": True,
        "user_id": row["user_id"],
        "status": "Active" if row["is_active"] else "Inactive",
    }