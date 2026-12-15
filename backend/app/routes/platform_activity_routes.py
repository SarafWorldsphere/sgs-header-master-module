from fastapi import APIRouter, Depends, HTTPException, Query
from saraswati_tenant.context import current_school
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.database import get_db

router = APIRouter()
# PLATFORM ACTIVITY ANALYTICS
# ==================================================

@router.get("/platform-activity")
def get_platform_activity(
    days: int = Query(7, ge=1, le=90),
    include_test_data: bool = Query(False),
    db: Session = Depends(get_db)
):
    try:
        tenant_id = current_school().tenant_id

        params = {
            "days": days,
            "include_test_data": include_test_data,
            "tenant_id": tenant_id,
        }

        scoped = """
            WITH scoped AS (
                SELECT *,
                    CASE
                        WHEN LOWER(BTRIM(role_name)) = 'student' THEN 'student'
                        WHEN LOWER(BTRIM(role_name)) = 'parent' THEN 'parent'
                        WHEN LOWER(BTRIM(role_name)) IN ('faculty', 'teacher') THEN 'faculty'
                        WHEN LOWER(BTRIM(role_name)) IN ('headmaster', 'head master') THEN 'headmaster'
                        ELSE NULL
                    END AS role_key
                FROM public.platform_activity_logs
                WHERE tenant_id = :tenant_id
                  AND created_at >= NOW() - make_interval(days => :days)
                  AND (
                      :include_test_data = TRUE
                      OR user_id NOT LIKE 'TEST_STAGE2_%'
                  )
            )
        """

        summary = db.execute(text(scoped + """
            SELECT
                COUNT(*) FILTER (
                    WHERE LOWER(BTRIM(activity_type)) = 'login'
                ) AS total_logins,
                COUNT(DISTINCT (role_key, user_id)) FILTER (
                    WHERE LOWER(BTRIM(activity_type)) = 'login'
                      AND role_key IS NOT NULL
                ) AS unique_users,
                COUNT(*) FILTER (
                    WHERE LOWER(BTRIM(activity_type)) = 'page_view'
                ) AS total_page_views,
                COUNT(*) FILTER (
                    WHERE LOWER(BTRIM(activity_type)) = 'content_view'
                ) AS total_content_views
            FROM scoped
        """), params).mappings().one()

        role_rows = db.execute(text(scoped + """
            SELECT
                role_key AS role_name,
                COUNT(*) FILTER (
                    WHERE LOWER(BTRIM(activity_type)) = 'login'
                ) AS login_count,
                COUNT(DISTINCT user_id) FILTER (
                    WHERE LOWER(BTRIM(activity_type)) = 'login'
                ) AS unique_users,
                COUNT(*) AS total_activities
            FROM scoped
            WHERE role_key IS NOT NULL
            GROUP BY role_key
            ORDER BY role_key
        """), params).mappings().all()

        daily_rows = db.execute(text(scoped + """
            SELECT
                TO_CHAR(created_at::date, 'YYYY-MM-DD') AS activity_date,
                COUNT(DISTINCT (role_key, user_id)) AS login_count
            FROM scoped
            WHERE LOWER(BTRIM(activity_type)) = 'login'
              AND role_key IS NOT NULL
            GROUP BY created_at::date
            ORDER BY created_at::date
        """), params).mappings().all()

        activity_rows = db.execute(text(scoped + """
            SELECT
                LOWER(BTRIM(activity_type)) AS activity_type,
                COUNT(*) AS activity_count
            FROM scoped
            GROUP BY LOWER(BTRIM(activity_type))
            ORDER BY activity_type
        """), params).mappings().all()

        return {
            "success": True,
            "period_days": days,
            "includes_test_data": include_test_data,
            "summary": dict(summary),
            "role_wise_activity": [dict(row) for row in role_rows],
            "daily_login_trend": [dict(row) for row in daily_rows],
            "activity_breakdown": [dict(row) for row in activity_rows]
        }

    except Exception as e:
        print(f"[Platform Activity Analytics] Error: {e}")
        raise HTTPException(
            status_code=500,
            detail="Unable to fetch platform activity analytics"
        )


# PLATFORM ACTIVITY - CLASS DROPDOWN

@router.get("/platform-activity/classes")
def get_platform_activity_classes(
    db: Session = Depends(get_db)
):
    try:
        rows = db.execute(text("""
            SELECT
                TRIM(class_name) AS class_name,
                ARRAY_AGG(
                    DISTINCT TRIM(section_name)
                    ORDER BY TRIM(section_name)
                ) FILTER (
                    WHERE NULLIF(TRIM(section_name), '') IS NOT NULL
                ) AS sections
            FROM public.class_master
            WHERE record_status = 'Active'
              AND NULLIF(TRIM(class_name), '') IS NOT NULL
              AND COALESCE(academic_year, '') NOT LIKE 'TEST_%'
              AND TRIM(class_name) NOT LIKE 'TEST_%'
            GROUP BY TRIM(class_name)
            ORDER BY TRIM(class_name)
        """)).mappings().all()

        return {
            "success": True,
            "classes": [
                {
                    "class_name": row["class_name"],
                    "sections": row["sections"] or []
                }
                for row in rows
            ]
        }

    except Exception as e:
        print(f"[Platform Activity Classes] Error: {e}")
        raise HTTPException(
            status_code=500,
            detail="Unable to fetch class options"
        )


# PLATFORM ACTIVITY - ROLE-WISE USERS

@router.get("/platform-activity/users")
def get_platform_activity_users(
    role: str = Query(..., description="Student, Parent, Faculty, or Headmaster"),
    class_name: str | None = Query(None),
    section: str | None = Query(None),
    days: int = Query(7, ge=1, le=90),
    db: Session = Depends(get_db)
):
    try:
        tenant_id = current_school().tenant_id
        normalized_role = role.strip().lower()

        if normalized_role not in {
            "student", "parent", "faculty", "teacher", "headmaster"
        }:
            raise HTTPException(status_code=400, detail="Invalid role")

        if normalized_role == "student":
            sql = """
                SELECT
                    s.student_id::text AS user_id,
                    s.student_email::text AS activity_user_id,
                    s.full_name,
                    'Student' AS role_name,
                    s.class_name,
                    s.section,
                    MAX(l.created_at) FILTER (
                        WHERE LOWER(l.activity_type) = 'login'
                    ) AS last_login,
                    COUNT(l.log_id) FILTER (
                        WHERE LOWER(l.activity_type) = 'login'
                          AND l.created_at >= NOW() - make_interval(days => :days)
                    ) AS logins_in_period
                FROM public.student_master s
                LEFT JOIN public.platform_activity_logs l
                    ON LOWER(BTRIM(l.user_id)) = LOWER(BTRIM(s.student_email))
                   AND LOWER(l.role_name) = 'student'
                   AND l.tenant_id = :tenant_id
                WHERE s.tenant_id = :tenant_id
                  AND s.record_status = 'Active'
                  AND (
                    CAST(:class_name AS TEXT) IS NULL
                    OR LOWER(TRIM(s.class_name)) =
                    LOWER(TRIM(CAST(:class_name AS TEXT)))
                )
                AND (
                    CAST(:section AS TEXT) IS NULL
                    OR LOWER(TRIM(s.section)) =
                    LOWER(TRIM(CAST(:section AS TEXT)))
                )
                GROUP BY s.student_id, s.full_name, s.class_name, s.section
                ORDER BY s.full_name
            """
        elif normalized_role == "parent":
            sql = """
                SELECT DISTINCT
                    p.parent_id::text AS user_id,
                    p.email::text AS activity_user_id,
                    p.full_name,
                    'Parent' AS role_name,
                    s.class_name,
                    s.section,
                    (
                        SELECT MAX(l.created_at)
                        FROM public.platform_activity_logs l
                        WHERE l.user_id = p.phone
                          AND LOWER(l.role_name) = 'parent'
                          AND l.tenant_id = :tenant_id
                          AND LOWER(l.activity_type) = 'login'
                    ) AS last_login,
                    (
                        SELECT COUNT(*)
                        FROM public.platform_activity_logs l
                        WHERE l.user_id = p.phone
                          AND LOWER(l.role_name) = 'parent'
                          AND l.tenant_id = :tenant_id
                          AND LOWER(l.activity_type) = 'login'
                          AND l.created_at >= NOW() - make_interval(days => :days)
                    ) AS logins_in_period
                FROM public.parent_master p
                JOIN public.parent_student_map psm
                    ON psm.parent_id = p.parent_id
                JOIN public.student_master s
                    ON s.student_id = psm.student_id
                WHERE p.tenant_id = :tenant_id
                  AND s.tenant_id = :tenant_id
                  AND s.record_status = 'Active'
                  
                AND (
                    CAST(:class_name AS TEXT) IS NULL
                    OR LOWER(TRIM(s.class_name)) =
                    LOWER(TRIM(CAST(:class_name AS TEXT)))
                )
                AND (
                    CAST(:section AS TEXT) IS NULL
                    OR LOWER(TRIM(s.section)) =
                    LOWER(TRIM(CAST(:section AS TEXT)))
                )

                ORDER BY p.full_name
            """
        elif normalized_role in {"faculty", "teacher"}:
            sql = """
                SELECT
                    t.teacher_id::text AS user_id,
                    t.email_id::text AS activity_user_id,
                    t.full_name,
                    'Faculty' AS role_name,
                    NULL::text AS class_name,
                    NULL::text AS section,
                    (
                        SELECT MAX(l.created_at)
                        FROM public.platform_activity_logs l
                        WHERE l.user_id = t.teacher_id::text
                          AND LOWER(l.role_name) IN ('faculty', 'teacher')
                          AND l.tenant_id = :tenant_id
                          AND LOWER(l.activity_type) = 'login'
                    ) AS last_login,
                    (
                        SELECT COUNT(*)
                        FROM public.platform_activity_logs l
                        WHERE l.user_id = t.teacher_id::text
                          AND LOWER(l.role_name) IN ('faculty', 'teacher')
                          AND l.tenant_id = :tenant_id
                          AND LOWER(l.activity_type) = 'login'
                          AND l.created_at >= NOW() - make_interval(days => :days)
                    ) AS logins_in_period
                FROM public.teacher_master t
                WHERE t.tenant_id = :tenant_id
                  AND t.is_active = TRUE

                ORDER BY t.full_name
            """
        else:
            sql = """
                SELECT
                    u.user_id::text AS user_id,
                    u.email_id::text AS activity_user_id,
                    u.full_name,
                    r.role_name,
                    NULL::text AS class_name,
                    NULL::text AS section,
                    (
                        SELECT MAX(l.created_at)
                        FROM public.platform_activity_logs l
                        WHERE l.user_id = u.user_id::text
                          AND LOWER(l.role_name) = 'headmaster'
                          AND l.tenant_id = :tenant_id
                          AND LOWER(l.activity_type) = 'login'
                    ) AS last_login,
                    (
                        SELECT COUNT(*)
                        FROM public.platform_activity_logs l
                        WHERE l.user_id = u.user_id::text
                          AND LOWER(l.role_name) = 'headmaster'
                          AND l.tenant_id = :tenant_id
                          AND LOWER(l.activity_type) = 'login'
                          AND l.created_at >= NOW() - make_interval(days => :days)
                    ) AS logins_in_period
                FROM public.users_masters u
                JOIN public.role_response r ON r.tenant_id = u.tenant_id
                                      AND r.role_id = u.role_id
                WHERE u.tenant_id = :tenant_id
                  AND LOWER(r.role_name) = 'headmaster'
                  AND u.is_active = TRUE
                  AND u.record_status = 'Active'
                ORDER BY u.full_name
            """

        rows = db.execute(
            text(sql),
            {
                "class_name": class_name,
                "section": section,
                "days": days,
                "tenant_id": tenant_id
            }
        ).mappings().all()

        return {
            "success": True,
            "role": role,
            "class_name": class_name,
            "section": section,
            "period_days": days,
            "count": len(rows),
            "users": [dict(row) for row in rows]
        }

    except HTTPException:
        raise
    except Exception as e:
        print(f"[Platform Activity Users] Error: {e}")
        raise HTTPException(
            status_code=500,
            detail="Unable to fetch platform users"
        )




# PLATFORM ACTIVITY - USER COUNTS


@router.get("/platform-activity/user-counts")
def get_platform_user_counts(
    days: int = Query(7, ge=1, le=90),
    db: Session = Depends(get_db),
):
    try:
        tenant_id = current_school().tenant_id

        total_queries = {
            "student": """
                SELECT COUNT(*) AS total
                FROM public.student_master
                WHERE tenant_id = :tenant_id
                  AND record_status = 'Active'
            """,
            "parent": """
                SELECT COUNT(*) AS total
                FROM public.parent_master
                WHERE tenant_id = :tenant_id
            """,
            "faculty": """
                SELECT COUNT(*) AS total
                FROM public.teacher_master
                WHERE tenant_id = :tenant_id
                  AND is_active = TRUE
            """,
            "headmaster": """
                SELECT COUNT(DISTINCT u.user_id) AS total
                FROM public.users_masters u
                JOIN public.role_response r
                  ON r.tenant_id = u.tenant_id
                 AND r.role_id = u.role_id
                WHERE u.tenant_id = :tenant_id
                  AND LOWER(BTRIM(r.role_name)) IN ('headmaster', 'head master')
                  AND u.is_active = TRUE
                  AND u.record_status = 'Active'
            """,
        }

        active_rows = db.execute(text("""
            SELECT role_key, COUNT(DISTINCT user_id) AS active
            FROM (
                SELECT
                    user_id,
                    CASE
                        WHEN LOWER(BTRIM(role_name)) = 'student' THEN 'student'
                        WHEN LOWER(BTRIM(role_name)) = 'parent' THEN 'parent'
                        WHEN LOWER(BTRIM(role_name)) IN ('faculty', 'teacher') THEN 'faculty'
                        WHEN LOWER(BTRIM(role_name)) IN ('headmaster', 'head master') THEN 'headmaster'
                        ELSE NULL
                    END AS role_key
                FROM public.platform_activity_logs
                WHERE tenant_id = :tenant_id
                  AND LOWER(BTRIM(activity_type)) = 'login'
                  AND created_at >= NOW() - make_interval(days => :days)
                  AND user_id NOT LIKE 'TEST_STAGE2_%'
            ) login_users
            WHERE role_key IS NOT NULL
            GROUP BY role_key
        """), {"tenant_id": tenant_id, "days": days}).mappings().all()

        active_by_role = {
            row["role_key"]: int(row["active"] or 0)
            for row in active_rows
        }

        counts = []
        for role, sql in total_queries.items():
            result = db.execute(
                text(sql), {"tenant_id": tenant_id}
            ).mappings().one()

            total = int(result["total"] or 0)
            active = active_by_role.get(role, 0)

            counts.append({
                "role": role,
                "total": total,
                "active": active,
                "inactive": max(0, total - active),
            })

        return {
            "success": True,
            "period_days": days,
            "counts": counts,
        }

    except Exception as e:
        print("[Platform Activity User Counts] Error:", e)
        raise HTTPException(
            status_code=500,
            detail="Unable to fetch platform user counts",
        )


# PLATFORM ACTIVITY - INACTIVE USERS

@router.get("/platform-activity/inactive-users")
def get_platform_inactive_users(
    days: int = Query(7, ge=1, le=90),
    role: str = Query(..., description="Student, Parent, Faculty, or Headmaster"),
    class_name: str | None = Query(None),
    section: str | None = Query(None),
    db: Session = Depends(get_db)
):
    try:
        tenant_id = current_school().tenant_id
        normalized_role = role.strip().lower()

        if normalized_role not in {
            "student", "parent", "faculty", "teacher", "headmaster"
        }:
            raise HTTPException(status_code=400, detail="Invalid role")

        if normalized_role == "student":
            sql = """
                SELECT
                    s.student_id::text AS user_id,
                    s.student_email::text AS activity_user_id,
                    s.full_name,
                    'Student' AS role_name,
                    s.class_name,
                    s.section,
                    MAX(l.created_at) FILTER (
                        WHERE LOWER(l.activity_type) = 'login'
                    ) AS last_login
                FROM public.student_master s
                LEFT JOIN public.platform_activity_logs l
                    ON LOWER(BTRIM(l.user_id)) = LOWER(BTRIM(s.student_email))
                   AND LOWER(l.role_name) = 'student'
                   AND l.tenant_id = :tenant_id
                   AND LOWER(l.activity_type) = 'login'
                WHERE s.tenant_id = :tenant_id
                  AND s.record_status = 'Active'
                  AND (
                    CAST(:class_name AS TEXT) IS NULL
                    OR LOWER(TRIM(s.class_name)) =
                       LOWER(TRIM(CAST(:class_name AS TEXT)))
                  )
                  AND (
                    CAST(:section AS TEXT) IS NULL
                    OR LOWER(TRIM(s.section)) =
                       LOWER(TRIM(CAST(:section AS TEXT)))
                  )
                GROUP BY s.student_id, s.full_name, s.class_name, s.section
                HAVING MAX(l.created_at) IS NULL
                    OR MAX(l.created_at) < NOW() - make_interval(days => :days)
                ORDER BY s.full_name
            """

        elif normalized_role == "parent":
            sql = """
                SELECT
                    p.parent_id::text AS user_id,
                    p.email::text AS activity_user_id,
                    p.full_name,
                    'Parent' AS role_name,
                    s.class_name,
                    s.section,
                    MAX(l.created_at) FILTER (
                        WHERE LOWER(l.activity_type) = 'login'
                    ) AS last_login
                FROM public.parent_master p
                JOIN public.parent_student_map psm
                    ON psm.parent_id = p.parent_id
                JOIN public.student_master s
                    ON s.student_id = psm.student_id
                LEFT JOIN public.platform_activity_logs l
                    ON LOWER(BTRIM(l.user_id)) = LOWER(BTRIM(p.email))
                   AND LOWER(l.role_name) = 'parent'
                   AND l.tenant_id = :tenant_id
                   AND LOWER(l.activity_type) = 'login'
                WHERE p.tenant_id = :tenant_id
                  AND s.tenant_id = :tenant_id
                  AND s.record_status = 'Active'
                  AND (
                    CAST(:class_name AS TEXT) IS NULL
                    OR LOWER(TRIM(s.class_name)) =
                       LOWER(TRIM(CAST(:class_name AS TEXT)))
                  )
                  AND (
                    CAST(:section AS TEXT) IS NULL
                    OR LOWER(TRIM(s.section)) =
                       LOWER(TRIM(CAST(:section AS TEXT)))
                  )
                GROUP BY p.parent_id, p.full_name, s.class_name, s.section
                HAVING MAX(l.created_at) IS NULL
                    OR MAX(l.created_at) < NOW() - make_interval(days => :days)
                ORDER BY p.full_name
            """

        elif normalized_role in {"faculty", "teacher"}:
            sql = """
                SELECT
                    t.teacher_id::text AS user_id,
                    t.email_id::text AS activity_user_id,
                    t.full_name,
                    'Faculty' AS role_name,
                    NULL::text AS class_name,
                    NULL::text AS section,
                    MAX(l.created_at) FILTER (
                        WHERE LOWER(l.activity_type) = 'login'
                    ) AS last_login
                FROM public.teacher_master t
                LEFT JOIN public.platform_activity_logs l
                    ON LOWER(BTRIM(l.user_id)) = LOWER(BTRIM(t.email_id))
                   AND LOWER(l.role_name) IN ('faculty', 'teacher')
                   AND l.tenant_id = :tenant_id
                   AND LOWER(l.activity_type) = 'login'

                WHERE t.tenant_id = :tenant_id
                GROUP BY t.teacher_id, t.full_name
                HAVING MAX(l.created_at) IS NULL
                    OR MAX(l.created_at) < NOW() - make_interval(days => :days)
                ORDER BY t.full_name
            """ 

        else:
            sql = """
                SELECT
                    u.user_id::text AS user_id,
                    u.email_id::text AS activity_user_id,
                    u.full_name,
                    r.role_name,
                    NULL::text AS class_name,
                    NULL::text AS section,
                    MAX(l.created_at) FILTER (
                        WHERE LOWER(l.activity_type) = 'login'
                    ) AS last_login
                FROM public.users_masters u
                JOIN public.role_response r
                    ON r.tenant_id = u.tenant_id
                   AND r.role_id = u.role_id
                LEFT JOIN public.platform_activity_logs l
                    ON LOWER(BTRIM(l.user_id)) = LOWER(BTRIM(u.email_id))
                   AND LOWER(l.role_name) = 'headmaster'
                   AND l.tenant_id = :tenant_id
                   AND LOWER(l.activity_type) = 'login'
                WHERE u.tenant_id = :tenant_id
                  AND LOWER(r.role_name) = 'headmaster'
                  AND u.is_active = TRUE
                  AND u.record_status = 'Active'
                GROUP BY u.user_id, u.full_name, r.role_name
                HAVING MAX(l.created_at) IS NULL
                    OR MAX(l.created_at) < NOW() - make_interval(days => :days)
                ORDER BY u.full_name
            """

        rows = db.execute(
            text(sql),
            {
                "days": days,
                "class_name": class_name,
                "section": section,
                "tenant_id": tenant_id
            }
        ).mappings().all()

        return {
            "success": True,
            "role": role,
            "class_name": class_name,
            "section": section,
            "inactive_days": days,
            "count": len(rows),
            "users": [dict(row) for row in rows]
        }

    except HTTPException:
        raise
    except Exception as e:
        print(f"[Platform Inactive Users] Error: {e}")
        raise HTTPException(
            status_code=500,
            detail="Unable to fetch inactive users"
        )


@router.get("/platform-activity/feature-usage")
def get_platform_feature_usage(
    days: int = Query(30, ge=1, le=365),
    module_name: str | None = Query(None),
    db: Session = Depends(get_db),
):
    try:
        tenant_id = current_school().tenant_id
        query = text("""
            SELECT
                module_name,
                feature_used,
                COUNT(*) AS usage_count,
                COUNT(DISTINCT user_email) AS unique_users,
                COALESCE(SUM(total_tokens), 0) AS total_tokens,
                MAX(created_at) AS last_used_at
            FROM public.ai_usage_logs
            WHERE tenant_id = :tenant_id
              AND created_at >= NOW() - make_interval(days => :days)
              AND (
                    CAST(:module_name AS TEXT) IS NULL
                    OR LOWER(TRIM(module_name)) =
                       LOWER(TRIM(CAST(:module_name AS TEXT)))
                  )
            GROUP BY module_name, feature_used
            ORDER BY usage_count DESC, module_name, feature_used
        """)

        rows = db.execute(
            query,
            {
                "days": days,
                "module_name": module_name,
                "tenant_id": tenant_id,
            },
        ).mappings().all()

        total_usage = sum(row["usage_count"] for row in rows)
        total_tokens = sum(row["total_tokens"] for row in rows)
        unique_modules = len({
            row["module_name"] for row in rows
        })

        return {
            "success": True,
            "period_days": days,
            "module_name": module_name,
            "summary": {
                "total_usage": total_usage,
                "unique_modules": unique_modules,
                "total_tokens": total_tokens,
            },
            "count": len(rows),
            "features": [dict(row) for row in rows],
        }

    except Exception as e:
        print("Platform feature usage error:", str(e))
        raise HTTPException(
            status_code=500,
            detail="Unable to fetch AI feature usage",
        )


@router.get("/platform-activity/recent-events")
def get_platform_recent_events(
    limit: int = Query(20, ge=1, le=100),
    days: int = Query(7, ge=1, le=90),
    include_test_data: bool = Query(False),
    db: Session = Depends(get_db),
):
    try:
        tenant_id = current_school().tenant_id
        query = text("""
            SELECT
                l.log_id,
                l.user_id,
                l.user_name AS user_name,
                l.role_name,
                l.activity_type,
                l.login_method,
                l.page_path,
                l.created_at
            FROM public.platform_activity_logs l
            LEFT JOIN public.student_master st
                ON LOWER(l.role_name) = 'student'
               AND st.student_id::text = l.user_id
               AND st.tenant_id = l.tenant_id
            LEFT JOIN public.parent_master pa
                ON LOWER(l.role_name) = 'parent'
               AND pa.phone = l.user_id
               AND pa.tenant_id = l.tenant_id
            LEFT JOIN public.teacher_master te
                ON LOWER(l.role_name) IN ('faculty', 'teacher')
               AND te.teacher_id::text = l.user_id
               AND te.tenant_id = l.tenant_id
            LEFT JOIN public.users_masters hm
                ON LOWER(l.role_name) = 'headmaster'
               AND hm.user_id::text = l.user_id
               AND hm.tenant_id = l.tenant_id
            WHERE l.tenant_id = :tenant_id
              AND l.created_at >= NOW() - make_interval(days => :days)
              AND (
                    :include_test_data = TRUE
                    OR l.user_id NOT LIKE 'TEST_STAGE2_%'
                  )
            ORDER BY l.created_at DESC
            LIMIT :limit
        """)

        rows = db.execute(
            query,
            {
                "days": days,
                "tenant_id": tenant_id,
                "limit": limit,
                "include_test_data": include_test_data,
            },
        ).mappings().all()

        return {
            "success": True,
            "period_days": days,
            "limit": limit,
            "include_test_data": include_test_data,
            "count": len(rows),
            "events": [dict(row) for row in rows],
        }

    except Exception as e:
        print("Platform recent events error:", str(e))
        raise HTTPException(
            status_code=500,
            detail="Unable to fetch recent activity events",
        )


# ==================================================

# ==================================================
# PLATFORM ACTIVITY - USER HISTORY
# Uses existing SaaS platform_activity_logs schema
# ==================================================
@router.get("/platform-activity/users/{user_id}/history")
def get_platform_activity_user_history(
    user_id: str,
    role: str = Query(...),
    days: int = Query(90, ge=1, le=365),
    db: Session = Depends(get_db),
):
    try:
        tenant_id = current_school().tenant_id
        rows = db.execute(
            text("""
                SELECT
                    log_id,
                    user_id,
                    user_name AS full_name,
                    role_name,
                    activity_type,
                    login_method,
                    page_path,
                    created_at
                FROM public.platform_activity_logs
                WHERE tenant_id = :tenant_id
                  AND user_id = :user_id
                  AND LOWER(BTRIM(role_name)) = LOWER(BTRIM(:role))
                  AND created_at >= NOW() - make_interval(days => :days)
                ORDER BY created_at DESC
                LIMIT 500
            """),
            {
                "user_id": user_id,
                "role": role,
                "days": days,
                "tenant_id": tenant_id,
            },
        ).mappings().all()

        return {
            "success": True,
            "count": len(rows),
            "history": [dict(row) for row in rows],
        }

    except Exception as e:
        print("Platform activity user history error:", str(e))
        raise HTTPException(
            status_code=500,
            detail="Unable to fetch user activity history",
        )
