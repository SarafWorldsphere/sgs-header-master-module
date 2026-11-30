from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from sqlalchemy import text
from app.database import get_db
from saraswati_tenant.context import current_school

router = APIRouter()

# ================= NOTIFICATIONS =================
@router.get("/")
def get_notifications(db: Session = Depends(get_db)):
    tenant_id = current_school().tenant_id
    query = """
        SELECT notice_id, notice_title, notice_text, notice_date,
               applicable_class, is_read
        FROM public.notice_board
        WHERE tenant_id = :tenant_id
          AND record_status = 'Active'
        ORDER BY notice_id DESC;
    """

    result = db.execute(text(query), {"tenant_id": tenant_id}).mappings().all()
    return [dict(r) for r in result]


# ================= MARK READ =================
@router.put("/mark-read")
def mark_read(db: Session = Depends(get_db)):
    tenant_id = current_school().tenant_id
    db.execute(text("""
        UPDATE public.notice_board
        SET is_read = TRUE
        WHERE tenant_id = :tenant_id
          AND is_read = FALSE;
    """), {"tenant_id": tenant_id})

    db.commit()

    return {"message": "updated"}