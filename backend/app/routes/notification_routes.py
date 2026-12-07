
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from sqlalchemy import text
from app.database import get_db

router = APIRouter()


# ================= NOTIFICATIONS =================
@router.get("/")
def get_notifications(db: Session = Depends(get_db)):

    query = """
        SELECT
            n.notice_id,
            n.notice_title,
            n.notice_text,
            n.notice_date,
            n.applicable_class,
            n.recipient_role,
            n.target_type,
            n.target_details,
            n.is_read,
            st.full_name AS target_student_name
        FROM public.sgs_notice_board n
        LEFT JOIN public.sgs_student_master st
            ON st.student_id::text = n.target_details ->> 'student_id'
        WHERE n.record_status = 'Active'
        ORDER BY n.notice_id DESC;
    """

    result = db.execute(text(query)).mappings().all()
    return [dict(r) for r in result]


# ================= MARK READ =================
@router.put("/mark-read")
def mark_read(db: Session = Depends(get_db)):

    db.execute(text("""
        UPDATE public.sgs_notice_board
        SET is_read = TRUE
        WHERE is_read = FALSE;
    """))

    db.commit()

    return {"message": "updated"}
