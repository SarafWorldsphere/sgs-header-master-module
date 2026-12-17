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
        filters = """
            created_at >= NOW() - make_interval(days => :days)
            AND (
                :include_test_data = TRUE
                OR user_id NOT LIKE 'TEST_STAGE2_%'
            )
        """
        tenant_id = current_school().tenant_id
        filters += " AND tenant_id = :tenant_id "
        params = {
            "days": days,
            "include_test_data": include_test_data,
            "tenant_id": tenant_id,
        }

        # 1. Summary metrics
        summary = db.execute(text(f"""
            SELECT
                COUNT(*) FILTER (
                    WHERE activity_type = 'login'
                ) AS total_logins,
                COUNT(DISTINCT (role_name, user_id)) AS unique_users,
                COUNT(*) FILTER (
                    WHERE activity_type = 'page_view'
                ) AS total_page_views,
                COUNT(*) FILTER (
                    WHERE activity_type = 'content_view'
                ) AS total_content_views
            FROM public.platform_activity_logs
            WHERE {filters}
        """), params).mappings().one()

        # 2. Role-wise activity
        role_rows = db.execute(text(f"""
            SELECT
                role_name,
                COUNT(*) FILTER (
                    WHERE activity_type = 'login'
                ) AS login_count,
                COUNT(DISTINCT user_id) AS unique_users,
                COUNT(*) AS total_activities
            FROM public.platform_activity_logs
            WHERE {filters}
            GROUP BY role_name
            ORDER BY role_name
        """), params).mappings().all()

        # 3. Daily login trend
        daily_rows = db.execute(text(f"""
            WITH calendar AS (
                SELECT generate_series(
                    CURRENT_DATE - (:days - 1) * INTERVAL '1 day',
                    CURRENT_DATE,
                    INTERVAL '1 day'
                )::date AS activity_day
            ), daily AS (
                SELECT
                    created_at::date AS activity_day,
                    COUNT(DISTINCT (LOWER(BTRIM(role_name)), LOWER(BTRIM(user_id)))) AS login_count
                FROM public.platform_activity_logs
                WHERE {filters}
                  AND LOWER(BTRIM(activity_type)) = 'login'
                GROUP BY created_at::date
            )
            SELECT TO_CHAR(c.activity_day, 'YYYY-MM-DD') AS activity_date,
                   COALESCE(d.login_count, 0) AS login_count
            FROM calendar c
            LEFT JOIN daily d ON d.activity_day = c.activity_day
            ORDER BY c.activity_day
        """), params).mappings().all()

        # 4. Activity type breakdown
        activity_rows = db.execute(text(f"""
            SELECT
                activity_type,
                COUNT(*) AS activity_count
            FROM public.platform_activity_logs
            WHERE {filters}
            GROUP BY activity_type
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


@router.get("/platform-activity/roles")
def get_platform_activity_roles(db: Session = Depends(get_db)):
    try:
        tenant_id = current_school().tenant_id
        rows = db.execute(text("""
            SELECT DISTINCT BTRIM(role_name) AS role_name
            FROM public.roles
            WHERE tenant_id = :tenant_id
              AND NULLIF(BTRIM(role_name), '') IS NOT NULL
            ORDER BY BTRIM(role_name)
        """), {"tenant_id": tenant_id}).mappings().all()
        return {"success": True, "roles": [dict(r) for r in rows]}
    except Exception as e:
        print("[Platform Activity Roles] Error:", e)
        raise HTTPException(status_code=500, detail="Unable to fetch tenant roles")


# PLATFORM ACTIVITY - ROLE-WISE USERS

@router.get("/platform-activity/users")
def get_platform_activity_users(
    role: str = Query(...),
    class_name: str | None = Query(None),
    section: str | None = Query(None),
    days: int = Query(7, ge=1, le=90),
    db: Session = Depends(get_db),
):
    """Return tenant-scoped master users with login stats from the same log source as history."""
    try:
        tenant_id = current_school().tenant_id
        role_name = role.strip()
        normalized = role_name.lower().replace("_", " ").strip()
        params = {
            "tenant_id": tenant_id,
            "days": days,
            "role": role_name,
            "role_norm": normalized,
            "class_name": class_name,
            "section": section,
        }

        if normalized == "student":
            query = """
                SELECT s.student_id::text AS user_id, s.full_name, 'Student' AS role_name,
                       s.class_name, s.section,
                       MAX(l.created_at) FILTER (WHERE LOWER(BTRIM(l.activity_type))='login') AS last_login,
                       COUNT(l.log_id) FILTER (WHERE LOWER(BTRIM(l.activity_type))='login'
                           AND l.created_at >= NOW()-make_interval(days=>:days)) AS logins_in_period
                FROM public.student_master s
                LEFT JOIN public.platform_activity_logs l
                  ON l.tenant_id=s.tenant_id AND BTRIM(l.user_id)=s.student_id::text
                 AND LOWER(BTRIM(l.role_name))='student'
                WHERE s.tenant_id=:tenant_id AND s.record_status='Active'
                  AND (CAST(:class_name AS TEXT) IS NULL OR LOWER(BTRIM(s.class_name))=LOWER(BTRIM(CAST(:class_name AS TEXT))))
                  AND (CAST(:section AS TEXT) IS NULL OR LOWER(BTRIM(s.section))=LOWER(BTRIM(CAST(:section AS TEXT))))
                GROUP BY s.student_id,s.full_name,s.class_name,s.section ORDER BY s.full_name
            """
        elif normalized == "parent":
            query = """
                SELECT p.parent_id::text AS user_id,p.full_name,p.phone AS login_identifier,'Parent' AS role_name,
                       MIN(s.class_name) AS class_name,MIN(s.section) AS section,
                       MAX(l.created_at) FILTER (WHERE LOWER(BTRIM(l.activity_type))='login') AS last_login,
                       COUNT(l.log_id) FILTER (WHERE LOWER(BTRIM(l.activity_type))='login'
                           AND l.created_at >= NOW()-make_interval(days=>:days)) AS logins_in_period
                FROM public.parent_master p
                LEFT JOIN public.parent_student_map psm ON psm.parent_id=p.parent_id
                LEFT JOIN public.student_master s ON s.student_id=psm.student_id AND s.tenant_id=p.tenant_id
                LEFT JOIN public.platform_activity_logs l
                  ON l.tenant_id=p.tenant_id AND NULLIF(BTRIM(p.phone::text),'') IS NOT NULL
                 AND BTRIM(l.user_id)=BTRIM(p.phone::text) AND LOWER(BTRIM(l.role_name))='parent'
                WHERE p.tenant_id=:tenant_id
                  AND (CAST(:class_name AS TEXT) IS NULL OR LOWER(BTRIM(s.class_name))=LOWER(BTRIM(CAST(:class_name AS TEXT))))
                  AND (CAST(:section AS TEXT) IS NULL OR LOWER(BTRIM(s.section))=LOWER(BTRIM(CAST(:section AS TEXT))))
                GROUP BY p.parent_id,p.full_name,p.phone ORDER BY p.full_name
            """
        elif normalized in {"teacher", "teachers", "faculty"}:
            query = """
                SELECT t.teacher_id::text AS user_id,t.full_name,
                       COALESCE(NULLIF(BTRIM(t.email_id),''),NULLIF(BTRIM(t.phone::text),'')) AS login_identifier,
                       'Teacher' AS role_name,NULL::text AS class_name,NULL::text AS section,
                       MAX(l.created_at) FILTER (WHERE LOWER(BTRIM(l.activity_type))='login') AS last_login,
                       COUNT(l.log_id) FILTER (WHERE LOWER(BTRIM(l.activity_type))='login'
                           AND l.created_at >= NOW()-make_interval(days=>:days)) AS logins_in_period
                FROM public.teacher_master t
                LEFT JOIN public.platform_activity_logs l
                  ON l.tenant_id=t.tenant_id
                 AND LOWER(BTRIM(l.role_name)) IN ('teacher','faculty')
                 AND ((NULLIF(BTRIM(t.email_id),'') IS NOT NULL AND LOWER(BTRIM(l.user_id))=LOWER(BTRIM(t.email_id)))
                   OR (NULLIF(BTRIM(t.phone::text),'') IS NOT NULL AND BTRIM(l.user_id)=BTRIM(t.phone::text)))
                 AND (NULLIF(BTRIM(l.user_name),'') IS NULL OR NULLIF(BTRIM(t.full_name),'') IS NULL
                   OR LOWER(REGEXP_REPLACE(BTRIM(l.user_name),'[[:space:]]+',' ','g'))=
                      LOWER(REGEXP_REPLACE(BTRIM(t.full_name),'[[:space:]]+',' ','g')))
                WHERE t.tenant_id=:tenant_id AND t.is_active=TRUE
                GROUP BY t.teacher_id,t.full_name,t.email_id,t.phone ORDER BY t.full_name
            """
        else:
            # Admin / Headmaster: return every matching tenant master record. Do not
            # filter by is_active/record_status; these columns are inconsistently set
            # for provisioned admin accounts in existing tenant data.
            query = """
                SELECT u.user_id::text AS user_id, u.full_name,
                       COALESCE(NULLIF(BTRIM(u.email_id),''),NULLIF(BTRIM(u.mobile_no::text),'')) AS login_identifier,
                       COALESCE(NULLIF(BTRIM(u.role),''),NULLIF(BTRIM(r.role_name),''),:role) AS role_name,
                       NULL::text AS class_name,NULL::text AS section,
                       login_stats.last_login,COALESCE(login_stats.logins_in_period,0) AS logins_in_period
                FROM public.users_masters u
                LEFT JOIN public.roles r ON r.tenant_id=u.tenant_id AND r.role_id=u.role_id
                LEFT JOIN LATERAL (
                    SELECT MAX(l.created_at) AS last_login,
                           COUNT(*) FILTER (WHERE l.created_at >= NOW()-make_interval(days=>:days)) AS logins_in_period
                    FROM public.platform_activity_logs l
                    WHERE l.tenant_id=u.tenant_id
                      AND LOWER(BTRIM(l.activity_type))='login'
                      AND LOWER(REPLACE(BTRIM(l.role_name),'_',' ')) IN
                          (CASE WHEN :role_norm IN ('admin','school admin','school administrator') THEN 'admin' ELSE :role_norm END,
                           CASE WHEN :role_norm IN ('admin','school admin','school administrator') THEN 'school admin' ELSE :role_norm END,
                           CASE WHEN :role_norm IN ('admin','school admin','school administrator') THEN 'school administrator' ELSE :role_norm END)
                      AND (
                           (NULLIF(BTRIM(u.email_id),'') IS NOT NULL AND LOWER(BTRIM(l.user_id))=LOWER(BTRIM(u.email_id)))
                        OR (NULLIF(BTRIM(u.mobile_no::text),'') IS NOT NULL
                            AND NULLIF(REGEXP_REPLACE(COALESCE(l.user_id,''),'[^0-9]','','g'),'') IS NOT NULL
                            AND REGEXP_REPLACE(l.user_id,'[^0-9]','','g')=REGEXP_REPLACE(u.mobile_no::text,'[^0-9]','','g'))
                        OR BTRIM(l.user_id)=u.user_id::text
                      )
                      AND (
                           NULLIF(BTRIM(l.user_name),'') IS NULL
                        OR NULLIF(BTRIM(u.full_name),'') IS NULL
                        OR LOWER(REGEXP_REPLACE(BTRIM(l.user_name),'[[:space:]]+',' ','g'))=
                           LOWER(REGEXP_REPLACE(BTRIM(u.full_name),'[[:space:]]+',' ','g'))
                        OR NOT EXISTS (
                            SELECT 1 FROM public.users_masters dupe
                            WHERE dupe.tenant_id=u.tenant_id AND dupe.user_id<>u.user_id
                              AND ((NULLIF(BTRIM(u.email_id),'') IS NOT NULL AND LOWER(BTRIM(dupe.email_id))=LOWER(BTRIM(u.email_id)))
                                OR (NULLIF(BTRIM(u.mobile_no::text),'') IS NOT NULL AND
                                    REGEXP_REPLACE(COALESCE(dupe.mobile_no::text,''),'[^0-9]','','g') <>
                                    '' AND REGEXP_REPLACE(dupe.mobile_no::text,'[^0-9]','','g')=REGEXP_REPLACE(u.mobile_no::text,'[^0-9]','','g')))
                        )
                      )
                ) login_stats ON TRUE
                WHERE u.tenant_id=:tenant_id
                  AND (
                    LOWER(REPLACE(BTRIM(COALESCE(u.role,'')),'_',' '))=:role_norm
                    OR LOWER(REPLACE(BTRIM(COALESCE(r.role_name,'')),'_',' '))=:role_norm
                    OR (:role_norm IN ('admin','school admin','school administrator') AND
                        LOWER(REPLACE(BTRIM(COALESCE(u.role,'')),'_',' ')) IN ('admin','school admin','school administrator'))
                    OR (:role_norm IN ('admin','school admin','school administrator') AND
                        LOWER(REPLACE(BTRIM(COALESCE(r.role_name,'')),'_',' ')) IN ('admin','school admin','school administrator'))
                  )
                ORDER BY u.full_name NULLS LAST,u.user_id
            """

        result = db.execute(text(query), params).mappings().all()
        return {"success": True, "role": role_name, "period_days": days,
                "count": len(result), "users": [dict(x) for x in result]}
    except Exception as e:
        print("[Platform Activity Users] Error:", e)
        raise HTTPException(status_code=500, detail="Unable to fetch platform users")


@router.get("/platform-activity/inactive-users")
def get_platform_inactive_users(
    days: int = Query(7, ge=1, le=90), role: str = Query(...),
    class_name: str | None = Query(None), section: str | None = Query(None),
    db: Session = Depends(get_db),
):
    result=get_platform_activity_users(role, class_name, section, days, db)
    inactive=[u for u in result["users"] if not u.get("last_login") or u["last_login"] < __import__('datetime').datetime.now(u["last_login"].tzinfo) - __import__('datetime').timedelta(days=days)]
    return {"success":True,"role":role,"inactive_days":days,"count":len(inactive),"users":inactive}


# PLATFORM ACTIVITY - USER COUNTS

@router.get("/platform-activity/user-counts")
def get_platform_user_counts(
    days: int = Query(7, ge=1, le=90),
    db: Session = Depends(get_db),
):
    try:
        tenant_id = current_school().tenant_id
        queries = {
            "student": """
                SELECT
                    COUNT(*) AS total,
                    COUNT(*) FILTER (WHERE logins > 0) AS active
                FROM (
                    SELECT s.student_id,
                        COUNT(l.log_id) FILTER (
                            WHERE LOWER(l.activity_type) = 'login'
                              AND l.created_at >= NOW() - make_interval(days => :days)
                        ) AS logins
                    FROM public.student_master s
                    LEFT JOIN public.platform_activity_logs l
                        ON l.tenant_id = s.tenant_id
                       AND l.user_id = s.student_id::text
                       AND LOWER(l.role_name) = 'student'
                    WHERE s.tenant_id = :tenant_id
                      AND s.record_status = 'Active'
                    GROUP BY s.student_id
                ) x
            """,
            "parent": """
                SELECT
                    COUNT(*) AS total,
                    COUNT(*) FILTER (WHERE logins > 0) AS active
                FROM (
                    SELECT p.parent_id,
                        COUNT(l.log_id) FILTER (
                            WHERE LOWER(l.activity_type) = 'login'
                              AND l.created_at >= NOW() - make_interval(days => :days)
                        ) AS logins
                    FROM public.parent_master p
                    LEFT JOIN public.platform_activity_logs l
                        ON l.tenant_id = p.tenant_id
                       AND l.user_id = p.phone
                       AND LOWER(l.role_name) = 'parent'
                    WHERE p.tenant_id = :tenant_id
                    GROUP BY p.parent_id
                ) x
            """,
            "faculty": """
                SELECT
                    COUNT(*) AS total,
                    COUNT(*) FILTER (WHERE logins > 0) AS active
                FROM (
                    SELECT t.teacher_id,
                        COUNT(l.log_id) FILTER (
                            WHERE LOWER(l.activity_type) = 'login'
                              AND l.created_at >= NOW() - make_interval(days => :days)
                        ) AS logins
                    FROM public.teacher_master t
                    LEFT JOIN public.platform_activity_logs l
                        ON l.tenant_id = t.tenant_id
                       AND LOWER(l.role_name) IN ('faculty', 'teacher')
                       AND (LOWER(BTRIM(l.user_id))=LOWER(BTRIM(t.email_id)) OR BTRIM(l.user_id)=BTRIM(t.phone::text))
                       AND LOWER(REGEXP_REPLACE(BTRIM(COALESCE(l.user_name,'')), '[[:space:]]+', ' ', 'g'))=LOWER(REGEXP_REPLACE(BTRIM(COALESCE(t.full_name,'')), '[[:space:]]+', ' ', 'g'))
                    WHERE t.tenant_id = :tenant_id
                      AND t.is_active = TRUE
                    GROUP BY t.teacher_id
                ) x
            """,
            "headmaster": """
                SELECT
                    COUNT(*) AS total,
                    COUNT(*) FILTER (WHERE logins > 0) AS active
                FROM (
                    SELECT u.user_id,
                        COUNT(l.log_id) FILTER (
                            WHERE LOWER(l.activity_type) = 'login'
                              AND l.created_at >= NOW() - make_interval(days => :days)
                        ) AS logins
                    FROM public.users_masters u
                    JOIN public.roles r
                      ON r.tenant_id = u.tenant_id
                     AND r.role_id = u.role_id
                    LEFT JOIN public.platform_activity_logs l
                        ON l.tenant_id = u.tenant_id
                       AND (LOWER(BTRIM(l.user_id)) = LOWER(BTRIM(u.email_id)) OR BTRIM(l.user_id) = BTRIM(u.mobile_no) OR l.user_id = u.user_id::text)
                       AND (LOWER(BTRIM(l.role_name)) = LOWER(BTRIM(r.role_name)) OR (LOWER(BTRIM(r.role_name)) IN ('admin','school admin','school administrator') AND LOWER(BTRIM(l.role_name)) IN ('admin','school admin','school administrator')))
                    WHERE u.tenant_id = :tenant_id
                      AND LOWER(BTRIM(r.role_name)) IN ('headmaster','school admin','admin')
                      AND u.is_active = TRUE
                      AND u.record_status = 'Active'
                    GROUP BY u.user_id
                ) x
            """,
        }

        counts = []

        for role, sql in queries.items():
            result = db.execute(
                text(sql), {"days": days, "tenant_id": tenant_id}
            ).mappings().one()

            total = int(result["total"] or 0)
            active = int(result["active"] or 0)

            counts.append({
                "role": role,
                "total": total,
                "active": active,
                "inactive": total - active,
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
        normalized_role = role.strip().lower()

        if normalized_role not in {
            "student", "parent", "faculty", "teacher", "headmaster"
        }:
            raise HTTPException(status_code=400, detail="Invalid role")

        if normalized_role == "student":
            sql = """
                SELECT
                    s.student_id::text AS user_id,
                    s.full_name,
                    'Student' AS role_name,
                    s.class_name,
                    s.section,
                    MAX(l.created_at) FILTER (
                        WHERE LOWER(l.activity_type) = 'login'
                    ) AS last_login
                FROM public.student_master s
                LEFT JOIN public.platform_activity_logs l
                    ON l.user_id = s.student_id::text
                   AND LOWER(l.role_name) = 'student'
                   AND LOWER(l.activity_type) = 'login'
                WHERE s.record_status = 'Active'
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
                    ON l.user_id = p.phone
                   AND LOWER(l.role_name) = 'parent'
                   AND LOWER(l.activity_type) = 'login'
                WHERE s.record_status = 'Active'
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
                    t.full_name,
                    'Faculty' AS role_name,
                    NULL::text AS class_name,
                    NULL::text AS section,
                    MAX(l.created_at) FILTER (
                        WHERE LOWER(l.activity_type) = 'login'
                    ) AS last_login
                FROM public.teacher_master t
                LEFT JOIN public.platform_activity_logs l
                    ON l.tenant_id=t.tenant_id
                   AND (LOWER(BTRIM(l.user_id))=LOWER(BTRIM(t.email_id)) OR BTRIM(l.user_id)=BTRIM(t.phone::text))
                   AND LOWER(REGEXP_REPLACE(BTRIM(COALESCE(l.user_name,'')), '[[:space:]]+', ' ', 'g'))=LOWER(REGEXP_REPLACE(BTRIM(COALESCE(t.full_name,'')), '[[:space:]]+', ' ', 'g'))
                   AND LOWER(l.role_name) IN ('faculty', 'teacher')
                   AND LOWER(l.activity_type) = 'login'

                GROUP BY t.teacher_id, t.full_name
                HAVING MAX(l.created_at) IS NULL
                    OR MAX(l.created_at) < NOW() - make_interval(days => :days)
                ORDER BY t.full_name
            """ 

        else:
            sql = """
                SELECT
                    u.user_id::text AS user_id,
                    u.full_name,
                    r.role_name,
                    NULL::text AS class_name,
                    NULL::text AS section,
                    MAX(l.created_at) FILTER (
                        WHERE LOWER(l.activity_type) = 'login'
                    ) AS last_login
                FROM public.users_masters u
                JOIN public.roles r
                    ON r.tenant_id = u.tenant_id AND r.role_id = u.role_id
                LEFT JOIN public.platform_activity_logs l
                    ON l.user_id = u.user_id::text
                   AND LOWER(l.role_name) = 'headmaster'
                   AND LOWER(l.activity_type) = 'login'
                WHERE LOWER(r.role_name) = 'headmaster'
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
                "section": section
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
            LEFT JOIN public.parent_master pa
                ON LOWER(l.role_name) = 'parent'
               AND pa.phone = l.user_id
            LEFT JOIN public.teacher_master te
                ON LOWER(l.role_name) IN ('faculty', 'teacher')
               AND te.teacher_id::text = l.user_id
            LEFT JOIN public.users_masters hm
                ON LOWER(l.role_name) = 'headmaster'
               AND hm.user_id::text = l.user_id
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
                "tenant_id": tenant_id,
                "days": days,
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
    days: int = Query(365, ge=1, le=3650),
    identifier: str | None = Query(None),
    db: Session = Depends(get_db),
):
    """Return the selected tenant user's login history, newest first."""
    try:
        tenant_id = current_school().tenant_id
        normalized_role = role.strip().lower().replace("_", " ")
        if normalized_role in {"teacher", "teachers", "faculty"}:
            role_names = ["faculty", "teacher"]
        elif normalized_role in {"admin", "school admin", "school administrator"}:
            role_names = ["admin", "school admin", "school administrator"]
        elif normalized_role == "headmaster":
            role_names = ["headmaster"]
        else:
            role_names = [normalized_role]

        history = db.execute(
            text("""
                SELECT log_id, user_id, user_name AS full_name, role_name,
                       activity_type, login_method, page_path, created_at
                FROM public.platform_activity_logs
                WHERE tenant_id = :tenant_id
                  AND LOWER(BTRIM(role_name)) = ANY(:role_names)
                  AND LOWER(BTRIM(activity_type)) = 'login'
                  AND (
                    BTRIM(user_id) = BTRIM(:user_id)
                    OR (
                        NULLIF(BTRIM(:identifier), '') IS NOT NULL
                        AND LOWER(BTRIM(user_id)) = LOWER(BTRIM(:identifier))
                    )
                  )
                ORDER BY created_at DESC
                LIMIT 5000
            """),
            {
                "tenant_id": tenant_id,
                "role_names": role_names,
                "user_id": user_id,
                "identifier": identifier,
            },
        ).mappings().all()

        return {"success": True, "count": len(history), "history": [dict(row) for row in history]}
    except Exception as e:
        print("Platform activity user history error:", str(e))
        raise HTTPException(status_code=500, detail="Unable to fetch user login history")
