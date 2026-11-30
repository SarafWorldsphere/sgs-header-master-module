from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from sqlalchemy import text
from app.database import get_db
from saraswati_tenant.context import current_school

router = APIRouter()


@router.get("/")
def get_functions(db: Session = Depends(get_db)):
    query = """
        SELECT
            function_id AS event_id,
            function_name AS event_title,
            NULL::text AS event_description,
            function_date AS event_date,
            'function'::text AS event_type,
            NULL::text AS applicable_class,
            record_status
        FROM public.function_master
        WHERE tenant_id = CAST(:tenant_id AS uuid)
          AND record_status = 'Active'
        ORDER BY function_id DESC;
    """

    result = db.execute(
        text(query),
        {"tenant_id": current_school().tenant_id},
    ).mappings().all()

    return [dict(r) for r in result]
