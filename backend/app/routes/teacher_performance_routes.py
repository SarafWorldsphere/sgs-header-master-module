
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from saraswati_tenant.context import current_school
from app.database import get_db
from app.services.teacher_performance_service import (
    get_teacher_performance_activity,
)

router = APIRouter()


@router.get("/teacher-performance/activity")
def teacher_performance_activity(
    start_date: date | None = None,
    end_date: date | None = None,
    class_id: int | None = None,
    teacher_id: str | None = None,
    all_time: bool = False,
    db: Session = Depends(get_db),
):
    if not end_date:
        raise HTTPException(
            status_code=400,
            detail="End date is required",
        )

    if not all_time and not start_date:
        raise HTTPException(
            status_code=400,
            detail="Start date is required",
        )

    if start_date and start_date > end_date and not all_time:
        raise HTTPException(
            status_code=400,
            detail="Start date cannot be after end date",
        )

    school = current_school()

    if not school:
        raise HTTPException(
            status_code=400,
            detail="School context not available",
        )

    return get_teacher_performance_activity(
        db=db,
        tenant_id=str(school.tenant_id),
        start_date=start_date,
        end_date=end_date,
        class_id=class_id,
        teacher_id=teacher_id,
        all_time=all_time,
    )
