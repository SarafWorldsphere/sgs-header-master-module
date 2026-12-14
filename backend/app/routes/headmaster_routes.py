
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import text
from saraswati_tenant.context import current_school

from app.database import get_db

from app.controllers.headmaster_controller import (
    get_assignment_report,
    get_academic_analytics,
    get_teacher_performance,
    translate_for_headmaster,
    get_class_student_count,
    get_academic_analytics_subjects
)
from app.schemas.headmaster_schema import (
    AssignmentReportRequest,
    AcademicAnalyticsRequest,
    TeacherPerformanceRequest,
    TranslateRequest
)

router = APIRouter()

@router.get("/school-config")
def get_school_config():
    try:
        school = current_school()
        return {
            "success": True,
            "data": school.public_config()
        }
    except RuntimeError as e:
        raise HTTPException(status_code=400, detail=str(e))

# ==================================================
# GET HEADMASTER DETAILS
# ==================================================
@router.get("/")
def get_headmaster(db: Session = Depends(get_db)):

    query = """
        SELECT u.full_name, r.role_name
        FROM users_masters u
        JOIN role_response r ON r.role_id = u.role_id
        WHERE LOWER(r.role_name) = 'headmaster'
          AND u.is_active = TRUE
          AND u.record_status = 'Active'
        LIMIT 1
    """

    row = db.execute(text(query)).mappings().fetchone()

    if not row:
        return {
            "success": True,
            "data": {
                "name": "",
                "role": "Headmaster"
            }
        }

    return {
        "success": True,
        "data": {
            "name": row["full_name"],
            "role": row["role_name"]
        }
    }


# ==================================================
# ASSIGNMENT REPORT
# ==================================================
@router.post("/assignment-report")
def assignment(
    payload: AssignmentReportRequest,
    db: Session = Depends(get_db)
):
    data = payload.model_dump()
    user_info = data["user_info"]

    return get_assignment_report(db, data, user_info)


# ==================================================
# ACADEMIC ANALYTICS
# ==================================================

# GET: Student Count for Selected Class and Section
@router.get("/academic-analytics/student-count")
def get_student_count(
    class_name: str | None = None,
    section_name: str = Query(...),
    class_id: int | None = Query(default=None, gt=0),
    db: Session = Depends(get_db)
):
    if class_id is None and not class_name:
        raise HTTPException(
            status_code=400,
            detail="class_id or class_name is required",
        )
    return get_class_student_count(
        db=db,
        class_name=class_name,
        section_name=section_name,
        class_id=class_id,
    )


# GET: Available Subjects for Selected Class
@router.get("/academic-analytics/subjects")
def get_subjects(
    class_id: int | None = Query(default=None, gt=0),
    class_name: str | None = None,
    db: Session = Depends(get_db)
):
    return get_academic_analytics_subjects(
        db=db,
        class_id=class_id,
        class_name=class_name
    )


# POST: Generate Academic Analytics Report
@router.post("/academic-analytics")
def academic(
    payload: AcademicAnalyticsRequest,
    db: Session = Depends(get_db)
):
    data = payload.model_dump()

    user_info = data.get("user_info", {})

    return get_academic_analytics(
        db=db,
        payload=data,
        user_info=user_info
    )


# ==================================================
# TEACHER PERFORMANCE
# ==================================================
@router.post("/teacher-performance")
def teacher(
    payload: TeacherPerformanceRequest,
    db: Session = Depends(get_db)
):
    data = payload.model_dump()
    user_info = data["user_info"]

    return get_teacher_performance(db, data, user_info)



# ==================================================
# TRANSLATE
# ==================================================
@router.post("/translate")
def translate(
    payload: TranslateRequest,
    db: Session = Depends(get_db)
):
    data = payload.model_dump()
    user_info = data["user_info"]

    return translate_for_headmaster(
        db,
        data,
        user_info
    )
