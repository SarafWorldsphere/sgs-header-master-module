import json
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from sqlalchemy import text
from app.database import get_db
from saraswati_tenant.context import current_school

router = APIRouter()



def get_target_display(db, tenant_id, item):
    role = (item.get("recipient_role") or "").strip().lower()
    target_type = (item.get("target_type") or "").strip().lower()
    details = item.get("target_details")

    if isinstance(details, str):
        try:
            details = json.loads(details)
        except (TypeError, ValueError):
            details = {}

    if not isinstance(details, dict):
        details = {}

    def lookup_name(table, id_column, name_column, value):
        if value is None or str(value).strip() == "":
            return None
        result = db.execute(
            text(f"""
                SELECT {name_column}
                FROM public.{table}
                WHERE tenant_id = :tenant_id
                  AND CAST({id_column} AS TEXT) = :target_id
                LIMIT 1
            """),
            {"tenant_id": tenant_id, "target_id": str(value)}
        ).scalar()
        return str(result).strip() if result else None

    if target_type in {"all", "school"}:
        if role in {"student", "students"}:
            return "All Students"
        if role in {"teacher", "teachers"}:
            return "All Teachers"
        if role in {"parent", "parents"}:
            return "All Parents"
        return "Everyone"

    if target_type == "subject":
        subject = details.get("subject_name")
        return f"Subject - {subject}" if subject else "Subject"

    if target_type == "class_teacher":
        class_id = details.get("class_id")
        class_name = lookup_name(
            "class_master", "class_id", "class_name", class_id
        ) if class_id is not None else None

        section = details.get("section") or details.get("section_name")
        parts = []
        if class_name:
            parts.append(class_name)
        elif class_id is not None:
            parts.append(f"Class ID: {class_id}")

        if section:
            section_text = str(section).strip()
            if section_text.lower() in {"all", "all sections"}:
                parts.append("All Sections")
            else:
                parts.append(f"Section {section_text}")

        return "Class Teacher - " + ", ".join(parts) if parts else "Class Teacher"

    labels = []

    if details.get("teacher_id") is not None:
        value = details["teacher_id"]
        name = lookup_name("teacher_master", "teacher_id", "full_name", value)
        labels.append(f"Teacher - {name or f'Teacher ID: {value}'}")

    if details.get("student_id") is not None:
        value = details["student_id"]
        name = lookup_name("student_master", "student_id", "full_name", value)
        labels.append(f"Student - {name or f'Student ID: {value}'}")

    if details.get("class_id") is not None:
        value = details["class_id"]
        name = lookup_name("class_master", "class_id", "class_name", value)
        labels.append(f"Class - {name or f'Class ID: {value}'}")

    class_name = details.get("class_name")
    if class_name:
        labels.append(f"Class - {class_name}")

    section = details.get("section") or details.get("section_name")
    if section:
        labels.append(f"Section - {section}")

    if details.get("subject_name"):
        labels.append(f"Subject - {details['subject_name']}")

    if labels:
        return ", ".join(labels)

    if target_type == "individual":
        if role in {"teacher", "teachers"}:
            return "Individual Teacher"
        if role in {"student", "students"}:
            return "Individual Student"
        if role in {"parent", "parents"}:
            return "Individual Parent"

    applicable_class = item.get("applicable_class")
    legacy = str(applicable_class or "").strip()

    if legacy.lower() in {"", "all", "everyone"}:
        if legacy.lower() == "everyone":
            return "Everyone"
        if role in {"student", "students"}:
            return "All Students"
        if role in {"teacher", "teachers"}:
            return "All Teachers"
        if role in {"parent", "parents"}:
            return "All Parents"
        return "Everyone"

    if legacy.isdigit():
        name = lookup_name("class_master", "class_id", "class_name", legacy)
        if name:
            return f"Class - {name}"

    if legacy.lower() == "students":
        return "All Students"
    if legacy.lower() == "teachers":
        return "All Teachers"
    if legacy.lower() == "parents":
        return "All Parents"

    return f"Class - {legacy}"


@router.get("/")
def get_notifications(db: Session = Depends(get_db)):
    tenant_id = current_school().tenant_id
    query = """
        SELECT notice_id, notice_title, notice_text, notice_date,
               applicable_class, recipient_role, target_type,
               target_details, is_read
        FROM public.notice_board
        WHERE tenant_id = :tenant_id
          AND record_status = 'Active'
        ORDER BY notice_id DESC;
    """

    result = db.execute(
        text(query), {"tenant_id": tenant_id}
    ).mappings().all()

    notifications = []
    for row in result:
        item = dict(row)
        item["target_display"] = get_target_display(db, tenant_id, item)
        notifications.append(item)

    return notifications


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
