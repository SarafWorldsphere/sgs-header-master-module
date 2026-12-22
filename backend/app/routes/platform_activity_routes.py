from fastapi import APIRouter,Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.database import get_db

router = APIRouter()

# ==================================================
# PLATFORM ACTIVITY ANALYTICS
# Uses existing public.sgs_user_activity_logs table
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

        params = {
            "days": days,
            "include_test_data": include_test_data
        }

        # 1. Summary metrics
        summary = db.execute(text(f"""
            SELECT
                COUNT(*) FILTER (
                    WHERE activity_type = 'login'
                ) AS total_logins,

                COUNT(DISTINCT (user_role, user_id)) FILTER (
                    WHERE activity_type = 'login'
                ) AS unique_users,

                COUNT(*) FILTER (
                    WHERE activity_type = 'page_view'
                ) AS total_page_views,

                COUNT(*) FILTER (
                    WHERE activity_type = 'content_view'
                ) AS total_content_views

            FROM public.sgs_user_activity_logs
            WHERE {filters}
        """), params).mappings().one()

        # 2. Role-wise activity
        role_rows = db.execute(text(f"""
            SELECT
                user_role AS role_name,

                COUNT(*) FILTER (
                    WHERE activity_type = 'login'
                ) AS login_count,

                COUNT(DISTINCT user_id) FILTER (
                    WHERE activity_type = 'login'
                ) AS unique_users,

                COUNT(*) AS total_activities

            FROM public.sgs_user_activity_logs
            WHERE {filters}
            GROUP BY user_role
            ORDER BY user_role
        """), params).mappings().all()

        # 3. Daily login trend
        daily_rows = db.execute(text(f"""
            SELECT
                TO_CHAR(days.activity_date, 'YYYY-MM-DD') AS activity_date,
                COUNT(DISTINCT logs.user_id) FILTER (WHERE LOWER(logs.activity_type) = 'login') AS login_count,
                COUNT(logs.log_id) FILTER (WHERE LOWER(logs.activity_type) = 'logout') AS logout_count
            FROM generate_series(
                CURRENT_DATE - (:days - 1) * INTERVAL '1 day',
                CURRENT_DATE,
                INTERVAL '1 day'
            ) AS days(activity_date)
            LEFT JOIN public.sgs_user_activity_logs logs
              ON logs.created_at >= days.activity_date
             AND logs.created_at < days.activity_date + INTERVAL '1 day'
             AND (
                    :include_test_data = TRUE
                    OR logs.user_id NOT LIKE 'TEST_STAGE2_%'
                 )
            GROUP BY days.activity_date
            ORDER BY days.activity_date
        """), params).mappings().all()

        # 4. Activity type breakdown
        activity_rows = db.execute(text(f"""
            SELECT
                activity_type,
                COUNT(*) AS activity_count

            FROM public.sgs_user_activity_logs
            WHERE {filters}

            GROUP BY activity_type
            ORDER BY activity_type
        """), params).mappings().all()

        return {
            "success": True,
            "period_days": days,
            "includes_test_data": include_test_data,
            "summary": dict(summary),
            "role_wise_activity": [
                dict(row) for row in role_rows
            ],
            "daily_login_trend": [
                dict(row) for row in daily_rows
            ],
            "activity_breakdown": [
                dict(row) for row in activity_rows
            ]
        }

    except Exception as e:
        print(f"[Platform Activity Analytics] Error: {e}")

        raise HTTPException(
            status_code=500,
            detail="Unable to fetch platform activity analytics"
        )


# ==================================================
# PLATFORM ACTIVITY - CLASS DROPDOWN
# ==================================================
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

            FROM public.sgs_class_master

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



# ==================================================
# PLATFORM ACTIVITY - ROLE DROPDOWN
# ==================================================
@router.get("/platform-activity/roles")
def get_platform_activity_roles(
    db: Session = Depends(get_db)
):
    try:
        rows = db.execute(text("""
            SELECT
                role_id,
                role_name
            FROM public.sgs_role_response
            WHERE record_status = 'Active'
              AND NULLIF(TRIM(role_name), '') IS NOT NULL
            ORDER BY role_id
        """)).mappings().all()

        return {
            "success": True,
            "roles": [
                {
                    "role_id": row["role_id"],
                    "role_name": row["role_name"]
                }
                for row in rows
            ]
        }

    except Exception as e:
        print(f"[Platform Activity Roles] Error: {e}")
        raise HTTPException(
            status_code=500,
            detail="Unable to fetch platform activity roles"
        )

# ==================================================
# PLATFORM ACTIVITY - ROLE-WISE USERS
# ==================================================
@router.get("/platform-activity/users")
def get_platform_activity_users(
    role: str = Query(
        ...,
        description="Student, Parent, Faculty, or Headmaster"
    ),
    class_name: str | None = Query(None),
    section: str | None = Query(None),
    days: int = Query(7, ge=1, le=90),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    search: str | None = Query(None, max_length=100),
    db: Session = Depends(get_db)
):
    try:
        normalized_role = role.strip().lower()

        if normalized_role not in {
            "student",
            "parent",
            "faculty",
            "teacher",
            "headmaster",
            "admin",
            "all"
        }:
            raise HTTPException(
                status_code=400,
                detail="Invalid role"
            )

        if normalized_role == "all":
            combined = []
            total_count = 0
            for child_role in ("student", "parent", "faculty", "headmaster", "admin"):
                result = get_platform_activity_users(
                    role=child_role,
                    class_name=class_name,
                    section=section,
                    days=days,
                    limit=limit,
                    offset=offset,
                    search=search,
                    db=db,
                )
                combined.extend(result["users"])
                total_count += result["total_count"]
            return {
                "success": True,
                "role": role,
                "period_days": days,
                "limit": limit,
                "offset": offset,
                "total_count": total_count,
                "count": len(combined),
                "users": combined,
            }

        if normalized_role == "student":

            sql = """
                SELECT
                    s.student_id::text AS user_id,
                    s.full_name,
                    'Student' AS role_name,
                    COALESCE(NULLIF(TRIM(s.class_name), ''), NULLIF(TRIM(c.class_name), '')) AS class_name,
                    COALESCE(NULLIF(TRIM(s.section), ''), NULLIF(TRIM(c.section_name), '')) AS section,

                    MAX(l.created_at) FILTER (
                        WHERE LOWER(l.activity_type) = 'login'
                    ) AS last_login,

                    COUNT(l.log_id) FILTER (
                        WHERE LOWER(l.activity_type) = 'login'
                          AND l.created_at >= NOW()
                              - make_interval(days => :days)
                    ) AS logins_in_period

                FROM public.sgs_student_master s

                LEFT JOIN public.sgs_class_master c
                    ON c.class_id = s.class_id

                LEFT JOIN public.sgs_user_activity_logs l
                    ON l.user_id = s.student_id::text
                   AND LOWER(l.user_role) = 'student'

                WHERE s.record_status = 'Active'

                  AND (
                    CAST(:class_name AS TEXT) IS NULL
                    OR LOWER(TRIM(COALESCE(NULLIF(TRIM(s.class_name), ''), NULLIF(TRIM(c.class_name), '')))) =
                       LOWER(TRIM(CAST(:class_name AS TEXT)))
                  )

                  AND (
                    CAST(:section AS TEXT) IS NULL
                    OR LOWER(TRIM(COALESCE(NULLIF(TRIM(s.section), ''), NULLIF(TRIM(c.section_name), '')))) =
                       LOWER(TRIM(CAST(:section AS TEXT)))
                  )

                GROUP BY
                    s.student_id,
                    s.full_name,
                    COALESCE(NULLIF(TRIM(s.class_name), ''), NULLIF(TRIM(c.class_name), '')),
                    COALESCE(NULLIF(TRIM(s.section), ''), NULLIF(TRIM(c.section_name), '')),
                    c.class_name,
                    c.section_name

                HAVING COUNT(l.log_id) FILTER (
                    WHERE LOWER(l.activity_type) = 'login'
                      AND l.created_at >= NOW()
                          - make_interval(days => :days)
                ) > 0

                ORDER BY s.full_name
            """

        elif normalized_role == "parent":

            sql = """
                SELECT
                    p.parent_id::text AS user_id,
                    p.full_name,
                    'Parent' AS role_name,
                    STRING_AGG(DISTINCT CONCAT_WS(' · ', s.full_name,
                        NULLIF(TRIM(COALESCE(NULLIF(TRIM(s.class_name), ''), NULLIF(TRIM(c.class_name), ''))), ''),
                        NULLIF(TRIM(COALESCE(NULLIF(TRIM(s.section), ''), NULLIF(TRIM(c.section_name), ''))), '')
                    ), '; ' ORDER BY CONCAT_WS(' · ', s.full_name,
                        NULLIF(TRIM(COALESCE(NULLIF(TRIM(s.class_name), ''), NULLIF(TRIM(c.class_name), ''))), ''),
                        NULLIF(TRIM(COALESCE(NULLIF(TRIM(s.section), ''), NULLIF(TRIM(c.section_name), ''))), '')
                    )) AS linked_students,

                    (
                        SELECT MAX(l.created_at)
                        FROM public.sgs_user_activity_logs l
                        WHERE l.user_id = p.phone
                          AND LOWER(l.user_role) = 'parent'
                          AND LOWER(l.activity_type) = 'login'
                    ) AS last_login,

                    (
                        SELECT COUNT(*)
                        FROM public.sgs_user_activity_logs l
                        WHERE l.user_id = p.phone
                          AND LOWER(l.user_role) = 'parent'
                          AND LOWER(l.activity_type) = 'login'
                          AND l.created_at >= NOW()
                              - make_interval(days => :days)
                    ) AS logins_in_period

                FROM public.sgs_parent_master p

                JOIN public.sgs_parent_student_map psm
                    ON psm.parent_id = p.parent_id

                JOIN public.sgs_student_master s
                    ON s.student_id = psm.student_id

                LEFT JOIN public.sgs_class_master c
                    ON c.class_id = s.class_id

                WHERE p.record_status = 'Active'
                  AND s.record_status = 'Active'
                  AND EXISTS (
                    SELECT 1
                    FROM public.sgs_user_activity_logs l
                    WHERE l.user_id = p.phone
                      AND LOWER(l.user_role) = 'parent'
                      AND LOWER(l.activity_type) = 'login'
                      AND l.created_at >= NOW()
                          - make_interval(days => :days)
                  )

                  AND (
                    CAST(:class_name AS TEXT) IS NULL
                    OR LOWER(TRIM(COALESCE(NULLIF(TRIM(s.class_name), ''), NULLIF(TRIM(c.class_name), '')))) =
                       LOWER(TRIM(CAST(:class_name AS TEXT)))
                  )

                  AND (
                    CAST(:section AS TEXT) IS NULL
                    OR LOWER(TRIM(COALESCE(NULLIF(TRIM(s.section), ''), NULLIF(TRIM(c.section_name), '')))) =
                       LOWER(TRIM(CAST(:section AS TEXT)))
                  )

                GROUP BY p.parent_id, p.full_name, p.phone

                ORDER BY p.full_name
            """

        elif normalized_role in {"faculty", "teacher"}:

            sql = """
                SELECT
                    t.teacher_id::text AS user_id,
                    t.full_name,
                    'Faculty' AS role_name,
                    COALESCE((SELECT STRING_AGG(DISTINCT TRIM(cm.class_name), ', ' ORDER BY TRIM(cm.class_name))
                              FROM public.sgs_teacher_class_map m
                              LEFT JOIN public.sgs_class_master cm ON cm.class_id = m.class_id
                              WHERE m.teacher_id = t.teacher_id AND m.record_status = 'Active'
                                AND NULLIF(TRIM(cm.class_name), '') IS NOT NULL), '-') AS assigned_classes,
                    COALESCE((SELECT STRING_AGG(DISTINCT NULLIF(TRIM(m.section), ''), ', ' ORDER BY NULLIF(TRIM(m.section), ''))
                              FROM public.sgs_teacher_class_map m
                              WHERE m.teacher_id = t.teacher_id AND m.record_status = 'Active'
                                AND NULLIF(TRIM(m.section), '') IS NOT NULL), '-') AS assigned_sections,

                    (
                        SELECT MAX(l.created_at)
                        FROM public.sgs_user_activity_logs l
                        WHERE l.user_id = t.teacher_id::text
                          AND LOWER(l.user_role)
                              IN ('faculty', 'teacher')
                          AND LOWER(l.activity_type) = 'login'
                    ) AS last_login,

                    (
                        SELECT COUNT(*)
                        FROM public.sgs_user_activity_logs l
                        WHERE l.user_id = t.teacher_id::text
                          AND LOWER(l.user_role)
                              IN ('faculty', 'teacher')
                          AND LOWER(l.activity_type) = 'login'
                          AND l.created_at >= NOW()
                              - make_interval(days => :days)
                    ) AS logins_in_period

                FROM public.sgs_teacher_master t

                WHERE t.is_active = TRUE
                  AND COALESCE(t.record_status, 'Active') = 'Active'
                  AND EXISTS (
                    SELECT 1
                    FROM public.sgs_user_activity_logs l
                    WHERE l.user_id = t.teacher_id::text
                      AND LOWER(l.user_role) IN ('faculty', 'teacher')
                      AND LOWER(l.activity_type) = 'login'
                      AND l.created_at >= NOW()
                          - make_interval(days => :days)
                  )

                ORDER BY t.full_name
            """

        else:
            sql = """
                SELECT
                    u.user_id::text AS user_id,
                    u.full_name,
                    r.role_name,
                    NULL::text AS assigned_classes,
                    NULL::text AS assigned_sections,
                    (
                        SELECT MAX(l.created_at)
                        FROM public.sgs_user_activity_logs l
                        WHERE l.user_id = u.user_id::text
                          AND LOWER(BTRIM(l.user_role)) =
                              CASE WHEN :normalized_role = 'admin'
                                   THEN 'school admin'
                                   ELSE :normalized_role END
                          AND LOWER(l.activity_type) = 'login'
                    ) AS last_login,
                    (
                        SELECT COUNT(*)
                        FROM public.sgs_user_activity_logs l
                        WHERE l.user_id = u.user_id::text
                          AND LOWER(BTRIM(l.user_role)) =
                              CASE WHEN :normalized_role = 'admin'
                                   THEN 'school admin'
                                   ELSE :normalized_role END
                          AND LOWER(l.activity_type) = 'login'
                          AND l.created_at >= NOW()
                              - make_interval(days => :days)
                    ) AS logins_in_period
                FROM public.sgs_users_masters u
                JOIN public.sgs_role_response r
                    ON r.role_id = u.role_id
                WHERE LOWER(BTRIM(r.role_name)) = :normalized_role
                  AND u.is_active = TRUE
                  AND u.record_status = 'Active'
                  AND (
                    :normalized_role = 'admin'
                    OR EXISTS (
                        SELECT 1
                        FROM public.sgs_user_activity_logs l
                        WHERE l.user_id = u.user_id::text
                          AND LOWER(BTRIM(l.user_role)) =
                              CASE WHEN :normalized_role = 'admin'
                                   THEN 'school admin'
                                   ELSE :normalized_role END
                          AND LOWER(l.activity_type) = 'login'
                          AND l.created_at >= NOW()
                              - make_interval(days => :days)
                    )
                  )
                ORDER BY u.full_name
            """

        paged_sql = f"SELECT paged.*, COUNT(*) OVER() AS total_count FROM ({sql}) paged WHERE (:search IS NULL OR row_to_json(paged)::text ILIKE '%' || :search || '%') LIMIT :limit OFFSET :offset"
        rows = db.execute(
            text(paged_sql),
            {
                "class_name": class_name,
                "section": section,
                "days": days,
                "normalized_role": normalized_role,
                "limit": limit,
                "offset": offset,
                "search": search.strip() if search else None,
            }
        ).mappings().all()

        return {
            "success": True,
            "role": role,
            "class_name": class_name,
            "section": section,
            "period_days": days,
            "limit": limit,
            "offset": offset,
            "total_count": int(rows[0]["total_count"]) if rows else 0,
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


# ==================================================
# PLATFORM ACTIVITY - USER HISTORY
# ==================================================
@router.get("/platform-activity/users/{user_id}/history")
def get_platform_user_history(
    user_id: str,
    role: str = Query(...),
    days: int = Query(30, ge=1, le=365),
    db: Session = Depends(get_db),
):
    normalized_role = role.strip().lower()
    role_config = {
        "student": {
            "profile_sql": """
                SELECT s.student_id::text AS user_id, s.full_name,
                       'Student' AS role_name,
                       COALESCE(NULLIF(TRIM(s.class_name), ''), NULLIF(TRIM(c.class_name), '')) AS class_name,
                       COALESCE(NULLIF(TRIM(s.section), ''), NULLIF(TRIM(c.section_name), '')) AS section,
                       s.student_id::text AS log_user_id,
                       'student' AS log_role
                FROM public.sgs_student_master s
                LEFT JOIN public.sgs_class_master c ON c.class_id = s.class_id
                WHERE s.student_id::text = :user_id
                  AND s.record_status = 'Active'
                LIMIT 1
            """,
        },
        "parent": {
            "profile_sql": """
                SELECT p.parent_id::text AS user_id, p.full_name,
                       'Parent' AS role_name,
                       NULL::text AS class_name, NULL::text AS section,
                       p.phone::text AS log_user_id,
                       'parent' AS log_role
                FROM public.sgs_parent_master p
                WHERE p.parent_id::text = :user_id
                  AND p.record_status = 'Active'
                LIMIT 1
            """,
        },
        "faculty": {
            "profile_sql": """
                SELECT t.teacher_id::text AS user_id, t.full_name,
                       'Faculty' AS role_name,
                       NULL::text AS class_name, NULL::text AS section,
                       t.teacher_id::text AS log_user_id,
                       'faculty' AS log_role
                FROM public.sgs_teacher_master t
                WHERE t.teacher_id::text = :user_id
                  AND t.is_active = TRUE
                  AND COALESCE(t.record_status, 'Active') = 'Active'
                LIMIT 1
            """,
        },
        "teacher": {
            "profile_sql": """
                SELECT t.teacher_id::text AS user_id, t.full_name,
                       'Faculty' AS role_name,
                       NULL::text AS class_name, NULL::text AS section,
                       t.teacher_id::text AS log_user_id,
                       'faculty' AS log_role
                FROM public.sgs_teacher_master t
                WHERE t.teacher_id::text = :user_id
                  AND t.is_active = TRUE
                  AND COALESCE(t.record_status, 'Active') = 'Active'
                LIMIT 1
            """,
        },
        "headmaster": {
            "profile_sql": """
                SELECT u.user_id::text AS user_id, u.full_name,
                       r.role_name,
                       NULL::text AS class_name, NULL::text AS section,
                       u.user_id::text AS log_user_id,
                       'headmaster' AS log_role
                FROM public.sgs_users_masters u
                JOIN public.sgs_role_response r ON r.role_id = u.role_id
                WHERE u.user_id::text = :user_id
                  AND LOWER(BTRIM(r.role_name)) = 'headmaster'
                  AND u.is_active = TRUE
                  AND LOWER(BTRIM(u.record_status)) = 'active'
                LIMIT 1
            """,
        },
        "admin": {
            "profile_sql": """
                SELECT u.user_id::text AS user_id, u.full_name,
                       r.role_name,
                       NULL::text AS class_name, NULL::text AS section,
                       u.user_id::text AS log_user_id,
                       'school admin' AS log_role
                FROM public.sgs_users_masters u
                JOIN public.sgs_role_response r ON r.role_id = u.role_id
                WHERE u.user_id::text = :user_id
                  AND LOWER(BTRIM(r.role_name)) = 'admin'
                  AND u.is_active = TRUE
                  AND LOWER(BTRIM(u.record_status)) = 'active'
                LIMIT 1
            """,
        },
    }

    config = role_config.get(normalized_role)
    if not config:
        raise HTTPException(status_code=400, detail="Invalid role")

    try:
        profile = db.execute(
            text(config["profile_sql"]),
            {"user_id": user_id},
        ).mappings().first()
        if not profile:
            raise HTTPException(status_code=404, detail="User not found")

        events = db.execute(
            text("""
                SELECT log_id, activity_type, login_method,
                       CASE
                           WHEN LOWER(activity_type) = 'login' THEN
                               CASE LOWER(user_role)
                                   WHEN 'headmaster' THEN 'Headmaster Dashboard'\n                                   WHEN 'school admin' THEN 'Admin Dashboard'
                                   WHEN 'faculty' THEN 'Faculty Dashboard'
                                   WHEN 'teacher' THEN 'Faculty Dashboard'
                                   WHEN 'student' THEN 'Student Dashboard'
                                   WHEN 'parent' THEN 'Parent Dashboard'
                                   ELSE 'Dashboard'
                               END
                           ELSE NULL
                       END AS dashboard_name,
                       CASE WHEN LOWER(activity_type) = 'page_view' THEN module_name ELSE NULL END AS page_path,
                       session_id, created_at
                FROM public.sgs_user_activity_logs
                WHERE user_id = :log_user_id
                  AND LOWER(BTRIM(user_role)) = :log_role
                  AND created_at >= NOW() - make_interval(days => :days)
                ORDER BY created_at DESC
                LIMIT 500
            """),
            {
                "log_user_id": profile["log_user_id"],
                "log_role": profile["log_role"],
                "days": days,
            },
        ).mappings().all()

        return {
            "success": True,
            "period_days": days,
            "user": {
                key: profile[key]
                for key in ("user_id", "full_name", "role_name", "class_name", "section")
            },
            "events": [dict(event) for event in events],
        }
    except HTTPException:
        raise
    except Exception as e:
        print(f"[Platform User History] Error: {e}")
        raise HTTPException(status_code=500, detail="Unable to fetch user activity history")


# ==================================================
# PLATFORM ACTIVITY - USER COUNTS
# ==================================================
@router.get("/platform-activity/user-counts")
def get_platform_user_counts(
    days: int = Query(7, ge=1, le=90),
    db: Session = Depends(get_db),
):
    try:
        queries = {

            "student": """
                SELECT
                    COUNT(*) AS total,
                    COUNT(*) FILTER (WHERE logins > 0) AS active

                FROM (
                    SELECT
                        s.student_id,

                        COUNT(l.log_id) FILTER (
                            WHERE LOWER(l.activity_type) = 'login'
                              AND l.created_at >= NOW()
                                  - make_interval(days => :days)
                        ) AS logins

                    FROM public.sgs_student_master s

                    LEFT JOIN public.sgs_user_activity_logs l
                        ON l.user_id = s.student_id::text
                       AND LOWER(l.user_role) = 'student'

                    WHERE s.record_status = 'Active'

                    GROUP BY s.student_id
                ) x
            """,

            "parent": """
                SELECT
                    COUNT(*) AS total,
                    COUNT(*) FILTER (WHERE logins > 0) AS active

                FROM (
                    SELECT
                        p.parent_id,

                        COUNT(l.log_id) FILTER (
                            WHERE LOWER(l.activity_type) = 'login'
                              AND l.created_at >= NOW()
                                  - make_interval(days => :days)
                        ) AS logins

                    FROM public.sgs_parent_master p

                    LEFT JOIN public.sgs_user_activity_logs l
                        ON l.user_id = p.phone
                       AND LOWER(l.user_role) = 'parent'

                    WHERE p.record_status = 'Active'
                      AND EXISTS (
                          SELECT 1
                          FROM public.sgs_parent_student_map psm
                          JOIN public.sgs_student_master s
                            ON s.student_id = psm.student_id
                          WHERE psm.parent_id = p.parent_id
                            AND s.record_status = 'Active'
                      )

                    GROUP BY p.parent_id
                ) x
            """,

            "faculty": """
                SELECT
                    COUNT(*) AS total,
                    COUNT(*) FILTER (WHERE logins > 0) AS active

                FROM (
                    SELECT
                        t.teacher_id,

                        COUNT(l.log_id) FILTER (
                            WHERE LOWER(l.activity_type) = 'login'
                              AND l.created_at >= NOW()
                                  - make_interval(days => :days)
                        ) AS logins

                    FROM public.sgs_teacher_master t

                    LEFT JOIN public.sgs_user_activity_logs l
                        ON l.user_id = t.teacher_id::text
                       AND LOWER(l.user_role)
                           IN ('faculty', 'teacher')

                    WHERE t.is_active = TRUE
                      AND COALESCE(t.record_status, 'Active') = 'Active'

                    GROUP BY t.teacher_id
                ) x
            """,

            "headmaster": """
                SELECT
                    COUNT(*) AS total,
                    COUNT(*) FILTER (WHERE logins > 0) AS active

                FROM (
                    SELECT
                        u.user_id,

                        COUNT(l.log_id) FILTER (
                            WHERE LOWER(l.activity_type) = 'login'
                              AND l.created_at >= NOW()
                                  - make_interval(days => :days)
                        ) AS logins

                    FROM public.sgs_users_masters u

                    JOIN public.sgs_role_response r
                        ON r.role_id = u.role_id

                    LEFT JOIN public.sgs_user_activity_logs l
                        ON l.user_id = u.user_id::text
                       AND LOWER(l.user_role) = 'headmaster'

                    WHERE LOWER(r.role_name) = 'headmaster'
                      AND u.is_active = TRUE
                      AND u.record_status = 'Active'

                    GROUP BY u.user_id
                ) x
            """,
            "admin": """
                SELECT
                    COUNT(*) AS total,
                    COUNT(*) FILTER (WHERE logins > 0) AS active

                FROM (
                    SELECT
                        u.user_id,

                        COUNT(l.log_id) FILTER (
                            WHERE LOWER(l.activity_type) = 'login'
                              AND l.created_at >= NOW()
                                  - make_interval(days => :days)
                        ) AS logins

                    FROM public.sgs_users_masters u

                    JOIN public.sgs_role_response r
                        ON r.role_id = u.role_id

                    LEFT JOIN public.sgs_user_activity_logs l
                        ON l.user_id = u.user_id::text
                       AND LOWER(BTRIM(l.user_role)) = 'school admin'

                    WHERE LOWER(BTRIM(r.role_name)) = 'admin'
                      AND u.is_active = TRUE
                      AND LOWER(BTRIM(u.record_status)) = 'active'

                    GROUP BY u.user_id
                ) x
            """,
        }

        counts = []

        for role, sql in queries.items():

            result = db.execute(
                text(sql),
                {"days": days}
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


# ==================================================
# PLATFORM ACTIVITY - INACTIVE USERS
# ==================================================
@router.get("/platform-activity/inactive-users")
def get_platform_inactive_users(
    days: int = Query(7, ge=1, le=90),
    role: str = Query(
        ...,
        description="Student, Parent, Faculty, or Headmaster"
    ),
    class_name: str | None = Query(None),
    section: str | None = Query(None),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    search: str | None = Query(None, max_length=100),
    db: Session = Depends(get_db)
):
    try:
        normalized_role = role.strip().lower()

        if normalized_role not in {
            "student",
            "parent",
            "faculty",
            "teacher",
            "headmaster",
            "admin",
            "all"
        }:
            raise HTTPException(
                status_code=400,
                detail="Invalid role"
            )

        if normalized_role == "all":
            combined = []
            total_count = 0
            for child_role in ("student", "parent", "faculty", "headmaster", "admin"):
                result = get_platform_inactive_users(
                    role=child_role,
                    class_name=class_name,
                    section=section,
                    days=days,
                    limit=limit,
                    offset=offset,
                    search=search,
                    db=db,
                )
                combined.extend(result["users"])
                total_count += result["total_count"]
            return {
                "success": True,
                "role": role,
                "inactive_days": days,
                "limit": limit,
                "offset": offset,
                "total_count": total_count,
                "count": len(combined),
                "users": combined,
            }

        if normalized_role == "student":

            sql = """
                SELECT
                    s.student_id::text AS user_id,
                    s.full_name,
                    'Student' AS role_name,
                    COALESCE(NULLIF(TRIM(s.class_name), ''), NULLIF(TRIM(c.class_name), '')) AS class_name,
                    COALESCE(NULLIF(TRIM(s.section), ''), NULLIF(TRIM(c.section_name), '')) AS section,

                    MAX(l.created_at) FILTER (
                        WHERE LOWER(l.activity_type) = 'login'
                    ) AS last_login

                FROM public.sgs_student_master s

                LEFT JOIN public.sgs_class_master c
                    ON c.class_id = s.class_id

                LEFT JOIN public.sgs_user_activity_logs l
                    ON l.user_id = s.student_id::text
                   AND LOWER(l.user_role) = 'student'
                   AND LOWER(l.activity_type) = 'login'

                WHERE s.record_status = 'Active'

                  AND (
                    CAST(:class_name AS TEXT) IS NULL
                    OR LOWER(TRIM(COALESCE(NULLIF(TRIM(s.class_name), ''), NULLIF(TRIM(c.class_name), '')))) =
                       LOWER(TRIM(CAST(:class_name AS TEXT)))
                  )

                  AND (
                    CAST(:section AS TEXT) IS NULL
                    OR LOWER(TRIM(COALESCE(NULLIF(TRIM(s.section), ''), NULLIF(TRIM(c.section_name), '')))) =
                       LOWER(TRIM(CAST(:section AS TEXT)))
                  )

                GROUP BY
                    s.student_id,
                    s.full_name,
                    COALESCE(NULLIF(TRIM(s.class_name), ''), NULLIF(TRIM(c.class_name), '')),
                    COALESCE(NULLIF(TRIM(s.section), ''), NULLIF(TRIM(c.section_name), '')),
                    c.class_name,
                    c.section_name

                HAVING
                    MAX(l.created_at) IS NULL
                    OR MAX(l.created_at) <
                       NOW() - make_interval(days => :days)

                ORDER BY s.full_name
            """

        elif normalized_role == "parent":

            sql = """
                SELECT
                    p.parent_id::text AS user_id,
                    p.full_name,
                    'Parent' AS role_name,
                    STRING_AGG(DISTINCT CONCAT_WS(' · ', s.full_name,
                        NULLIF(TRIM(COALESCE(NULLIF(TRIM(s.class_name), ''), NULLIF(TRIM(c.class_name), ''))), ''),
                        NULLIF(TRIM(COALESCE(NULLIF(TRIM(s.section), ''), NULLIF(TRIM(c.section_name), ''))), '')
                    ), '; ' ORDER BY CONCAT_WS(' · ', s.full_name,
                        NULLIF(TRIM(COALESCE(NULLIF(TRIM(s.class_name), ''), NULLIF(TRIM(c.class_name), ''))), ''),
                        NULLIF(TRIM(COALESCE(NULLIF(TRIM(s.section), ''), NULLIF(TRIM(c.section_name), ''))), '')
                    )) AS linked_students,

                    MAX(l.created_at) FILTER (
                        WHERE LOWER(l.activity_type) = 'login'
                    ) AS last_login

                FROM public.sgs_parent_master p

                JOIN public.sgs_parent_student_map psm
                    ON psm.parent_id = p.parent_id

                JOIN public.sgs_student_master s
                    ON s.student_id = psm.student_id

                LEFT JOIN public.sgs_class_master c
                    ON c.class_id = s.class_id

                LEFT JOIN public.sgs_user_activity_logs l
                    ON l.user_id = p.phone
                   AND LOWER(l.user_role) = 'parent'
                   AND LOWER(l.activity_type) = 'login'

                WHERE p.record_status = 'Active'
                  AND s.record_status = 'Active'

                  AND (
                    CAST(:class_name AS TEXT) IS NULL
                    OR LOWER(TRIM(COALESCE(NULLIF(TRIM(s.class_name), ''), NULLIF(TRIM(c.class_name), '')))) =
                       LOWER(TRIM(CAST(:class_name AS TEXT)))
                  )

                  AND (
                    CAST(:section AS TEXT) IS NULL
                    OR LOWER(TRIM(COALESCE(NULLIF(TRIM(s.section), ''), NULLIF(TRIM(c.section_name), '')))) =
                       LOWER(TRIM(CAST(:section AS TEXT)))
                  )

                GROUP BY
                    p.parent_id,
                    p.full_name,
                    p.phone

                HAVING
                    MAX(l.created_at) IS NULL
                    OR MAX(l.created_at) <
                       NOW() - make_interval(days => :days)

                ORDER BY p.full_name
            """

        elif normalized_role in {"faculty", "teacher"}:

            sql = """
                SELECT
                    t.teacher_id::text AS user_id,
                    t.full_name,
                    'Faculty' AS role_name,
                    COALESCE((SELECT STRING_AGG(DISTINCT TRIM(cm.class_name), ', ' ORDER BY TRIM(cm.class_name))
                              FROM public.sgs_teacher_class_map m
                              LEFT JOIN public.sgs_class_master cm ON cm.class_id = m.class_id
                              WHERE m.teacher_id = t.teacher_id AND m.record_status = 'Active'
                                AND NULLIF(TRIM(cm.class_name), '') IS NOT NULL), '-') AS assigned_classes,
                    COALESCE((SELECT STRING_AGG(DISTINCT NULLIF(TRIM(m.section), ''), ', ' ORDER BY NULLIF(TRIM(m.section), ''))
                              FROM public.sgs_teacher_class_map m
                              WHERE m.teacher_id = t.teacher_id AND m.record_status = 'Active'
                                AND NULLIF(TRIM(m.section), '') IS NOT NULL), '-') AS assigned_sections,

                    MAX(l.created_at) FILTER (
                        WHERE LOWER(l.activity_type) = 'login'
                    ) AS last_login

                FROM public.sgs_teacher_master t

                LEFT JOIN public.sgs_user_activity_logs l
                    ON l.user_id = t.teacher_id::text
                   AND LOWER(l.user_role)
                       IN ('faculty', 'teacher')
                   AND LOWER(l.activity_type) = 'login'

                WHERE t.is_active = TRUE
                  AND COALESCE(t.record_status, 'Active') = 'Active'

                GROUP BY
                    t.teacher_id,
                    t.full_name

                HAVING
                    MAX(l.created_at) IS NULL
                    OR MAX(l.created_at) <
                       NOW() - make_interval(days => :days)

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

                FROM public.sgs_users_masters u

                JOIN public.sgs_role_response r
                    ON r.role_id = u.role_id

                LEFT JOIN public.sgs_user_activity_logs l
                    ON l.user_id = u.user_id::text
                   AND LOWER(BTRIM(l.user_role)) =
                       CASE WHEN :normalized_role = 'admin'
                            THEN 'school admin'
                            ELSE 'headmaster' END
                   AND LOWER(l.activity_type) = 'login'

                WHERE LOWER(BTRIM(r.role_name)) = :normalized_role
                  AND u.is_active = TRUE
                  AND u.record_status = 'Active'

                GROUP BY
                    u.user_id,
                    u.full_name,
                    r.role_name

                HAVING
                    MAX(l.created_at) IS NULL
                    OR MAX(l.created_at) <
                       NOW() - make_interval(days => :days)

                ORDER BY u.full_name
            """

        paged_sql = f"SELECT paged.*, COUNT(*) OVER() AS total_count FROM ({sql}) paged WHERE (:search IS NULL OR row_to_json(paged)::text ILIKE '%' || :search || '%') LIMIT :limit OFFSET :offset"
        rows = db.execute(
            text(paged_sql),
            {
                "days": days,
                "normalized_role": normalized_role,
                "class_name": class_name,
                "section": section,
                "limit": limit,
                "offset": offset,
                "search": search.strip() if search else None,
            }
        ).mappings().all()

        return {
            "success": True,
            "role": role,
            "class_name": class_name,
            "section": section,
            "inactive_days": days,
            "limit": limit,
            "offset": offset,
            "total_count": int(rows[0]["total_count"]) if rows else 0,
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


# ==================================================
# PLATFORM ACTIVITY - FEATURE USAGE
# Existing SGS AI usage logs table
# ==================================================
@router.get("/platform-activity/feature-usage")
def get_platform_feature_usage(
    days: int = Query(30, ge=1, le=365),
    module_name: str | None = Query(None),
    db: Session = Depends(get_db),
):
    try:
        query = text("""
            SELECT
                module_name,
                feature_used,
                COUNT(*) AS usage_count,
                COUNT(DISTINCT user_email) AS unique_users,
                COALESCE(SUM(total_tokens), 0) AS total_tokens,
                MAX(created_at_ist) AS last_used_at

            FROM public.sgs_ai_usage_logs

            WHERE created_at_ist >= NOW()
                  - make_interval(days => :days)

              AND (
                    CAST(:module_name AS TEXT) IS NULL
                    OR LOWER(TRIM(module_name)) =
                       LOWER(TRIM(CAST(:module_name AS TEXT)))
                  )

            GROUP BY module_name, feature_used

            ORDER BY
                usage_count DESC,
                module_name,
                feature_used
        """)

        rows = db.execute(
            query,
            {
                "days": days,
                "module_name": module_name,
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


# ==================================================
# PLATFORM ACTIVITY - RECENT EVENTS
# ==================================================
@router.get("/platform-activity/recent-events")
def get_platform_recent_events(
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    days: int = Query(7, ge=1, le=90),
    include_test_data: bool = Query(False),
    db: Session = Depends(get_db),
):
    try:
        query = text("""
            SELECT
                l.log_id,

                COALESCE(
                    NULLIF(BTRIM(l.user_name), ''),
                    st.full_name,
                    pa.full_name,
                    te.full_name,
                    hm.full_name,
                    'Unknown user'
                ) AS full_name,

                l.user_role AS role_name,
                l.activity_type,
                l.login_method,
                l.module_name AS page_path,
                l.created_at

            FROM public.sgs_user_activity_logs l

            LEFT JOIN public.sgs_student_master st
                ON LOWER(l.user_role) = 'student'
            AND st.student_id::text = l.user_id

            LEFT JOIN public.sgs_parent_master pa
                ON LOWER(l.user_role) = 'parent'
            AND pa.phone = l.user_id

            LEFT JOIN public.sgs_teacher_master te
                ON LOWER(l.user_role) IN ('faculty', 'teacher')
            AND te.teacher_id::text = l.user_id

            LEFT JOIN public.sgs_users_masters hm
                ON LOWER(l.user_role) IN ('headmaster', 'school admin')
            AND hm.user_id::text = l.user_id

            WHERE l.created_at >= NOW()
                - make_interval(days => :days)

            AND (
                    :include_test_data = TRUE
                    OR l.user_id NOT LIKE 'TEST_STAGE2_%'
                )

            AND LOWER(l.activity_type) IN ('login', 'logout')

            ORDER BY l.created_at DESC

        """)

        count_query = text(f"SELECT COUNT(*) FROM ({query.text}) events")
        total_count = db.execute(
            count_query,
            {
                "days": days,
                "include_test_data": include_test_data,
            },
        ).scalar_one()
        rows = db.execute(
            text(f"{query.text} LIMIT :limit OFFSET :offset"),
            {
                "days": days,
                "limit": limit,
                "offset": offset,
                "include_test_data": include_test_data,
            },
        ).mappings().all()

        return {
            "success": True,
            "period_days": days,
            "limit": limit,
            "offset": offset,
            "total_count": int(total_count or 0),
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





