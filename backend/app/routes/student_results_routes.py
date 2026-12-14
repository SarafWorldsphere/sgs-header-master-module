from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from saraswati_tenant.context import current_school
from app.database import get_db
from app.services.student_results_service import (
    get_student_result_options,
    get_student_results,
)

router = APIRouter()


def get_tenant_id():
    school = current_school()
    if not school:
        raise HTTPException(status_code=400, detail="School context not available")
    return str(school.tenant_id)


@router.get("/student-results/options")
def student_result_options(
    teacher_id: int,
    class_id: int,
    section: str,
    subject: str,
    db: Session = Depends(get_db),
):
    return get_student_result_options(
        db, get_tenant_id(), teacher_id, class_id, section, subject
    )


@router.get("/student-results")
def student_results(
    teacher_id: int,
    class_id: int,
    section: str,
    subject: str,
    exam_type: str,
    assessment_ids: list[int] = Query(...),
    db: Session = Depends(get_db),
):
    try:
        return get_student_results(
            db=db,
            tenant_id=get_tenant_id(),
            teacher_id=teacher_id,
            class_id=class_id,
            section=section,
            subject=subject,
            exam_type=exam_type,
            assessment_ids=assessment_ids,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

