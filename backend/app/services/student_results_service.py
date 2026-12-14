from sqlalchemy import text, bindparam
from sqlalchemy.orm import Session


def get_student_result_options(
    db: Session, tenant_id: str, teacher_id: int,
    class_id: int, section: str, subject: str
):
    assignment = db.execute(text("""
        SELECT 1
        FROM public.teacher_class_subject_map
        WHERE tenant_id = CAST(:tenant_id AS uuid)
          AND teacher_id = :teacher_id
          AND class_id = :class_id
          AND BTRIM(section) = BTRIM(:section)
          AND LOWER(BTRIM(subject_name)) = LOWER(BTRIM(:subject))
          AND is_active IS TRUE
        LIMIT 1
    """), locals()).first()

    if not assignment:
        return {"exam_types": [], "assessments": []}

    rows = db.execute(text("""
        SELECT
            a.assessment_id,
            a.title,
            a.assessment_date,
            a.max_marks,
            COALESCE(
                NULLIF(BTRIM(em.exam_type), ''),
                NULLIF(BTRIM(a.assessment_type), ''),
                'Other'
            ) AS exam_type,
            em.exam_name
        FROM public.assessments a
        LEFT JOIN public.exam_master em
          ON em.tenant_id = a.tenant_id
         AND em.exam_id = a.exam_id
         AND em.record_status = 'Active'
        WHERE a.tenant_id = CAST(:tenant_id AS uuid)
          AND a.teacher_id = :teacher_id
          AND a.class_id = :class_id
          AND BTRIM(a.section) = BTRIM(:section)
          AND LOWER(BTRIM(a.subject)) = LOWER(BTRIM(:subject))
          AND a.record_status = 'Active'
        ORDER BY a.assessment_date DESC NULLS LAST, a.assessment_id DESC
    """), {
        "tenant_id": tenant_id, "teacher_id": teacher_id,
        "class_id": class_id, "section": section, "subject": subject
    }).mappings().all()

    assessments = [
        {
            "assessment_id": row["assessment_id"],
            "title": row["title"] or row["exam_name"] or "Assessment",
            "assessment_date": str(row["assessment_date"]) if row["assessment_date"] else None,
            "max_marks": float(row["max_marks"]) if row["max_marks"] is not None else None,
            "exam_type": row["exam_type"],
        }
        for row in rows
    ]
    return {
        "exam_types": sorted({item["exam_type"] for item in assessments}),
        "assessments": assessments,
    }


def get_student_results(
    db: Session, tenant_id: str, teacher_id: int, class_id: int,
    section: str, subject: str, exam_type: str, assessment_ids: list[int]
):
    if not 2 <= len(assessment_ids) <= 5:
        raise ValueError("Select between 2 and 5 assessments.")

    if len(set(assessment_ids)) != len(assessment_ids):
        raise ValueError("Duplicate assessments are not allowed.")

    selected = db.execute(
        text("""
            SELECT a.assessment_id, a.title, a.assessment_date, a.max_marks,
                   COALESCE(
                       NULLIF(BTRIM(em.exam_type), ''),
                       NULLIF(BTRIM(a.assessment_type), ''),
                       'Other'
                   ) AS exam_type
            FROM public.assessments a
            LEFT JOIN public.exam_master em
              ON em.tenant_id = a.tenant_id
             AND em.exam_id = a.exam_id
             AND em.record_status = 'Active'
            WHERE a.tenant_id = CAST(:tenant_id AS uuid)
              AND a.teacher_id = :teacher_id
              AND a.class_id = :class_id
              AND BTRIM(a.section) = BTRIM(:section)
              AND LOWER(BTRIM(a.subject)) = LOWER(BTRIM(:subject))
              AND a.record_status = 'Active'
              AND a.assessment_id IN :assessment_ids
        """).bindparams(bindparam("assessment_ids", expanding=True)),
        {
            "tenant_id": tenant_id, "teacher_id": teacher_id,
            "class_id": class_id, "section": section, "subject": subject,
            "assessment_ids": assessment_ids,
        },
    ).mappings().all()

    selected_by_id = {int(row["assessment_id"]): row for row in selected}
    if len(selected_by_id) != len(assessment_ids):
        raise ValueError("One or more selected assessments are invalid for this teacher and class.")

    ordered = [selected_by_id[item] for item in assessment_ids]
    for item in ordered:
        resolved_type = item["exam_type"]
        if resolved_type.lower() != exam_type.lower():
            raise ValueError("Selected assessments must belong to the chosen exam type.")

    result_rows = db.execute(
        text("""
            SELECT
                s.student_id,
                s.roll_no,
                s.full_name,
                r.assessment_id,
                r.marks_obtained,
                r.is_absent
            FROM public.student_master s
            LEFT JOIN public.assessment_results r
              ON r.tenant_id = s.tenant_id
             AND r.student_id = s.student_id
             AND r.assessment_id IN :assessment_ids
             AND r.record_status = 'Active'
            WHERE s.tenant_id = CAST(:tenant_id AS uuid)
              AND s.class_id = :class_id
              AND BTRIM(s.section) = BTRIM(:section)
              AND s.is_active IS TRUE
              AND s.record_status = 'Active'
            ORDER BY
              CASE WHEN s.roll_no ~ '^[0-9]+$' THEN 0 ELSE 1 END,
              CASE WHEN s.roll_no ~ '^[0-9]+$' THEN s.roll_no::bigint END,
              s.roll_no, s.full_name
        """).bindparams(bindparam("assessment_ids", expanding=True)),
        {
            "tenant_id": tenant_id, "class_id": class_id,
            "section": section, "assessment_ids": assessment_ids,
        },
    ).mappings().all()

    students = {}
    seen = set()
    for row in result_rows:
        sid = int(row["student_id"])
        student = students.setdefault(sid, {
            "student_id": sid,
            "roll_no": row["roll_no"],
            "student_name": row["full_name"],
            "results": {},
        })
        aid = row["assessment_id"]
        if aid is not None:
            key = (sid, int(aid))
            if key in seen:
                raise ValueError(
                    f"Duplicate active result records found for student_id={sid}, assessment_id={aid}."
                )
            seen.add(key)
            student["results"][int(aid)] = {
                "marks_obtained": (
                    float(row["marks_obtained"])
                    if row["marks_obtained"] is not None else None
                ),
                "is_absent": bool(row["is_absent"]),
            }

    assessments = []
    for row in ordered:
        assessments.append({
            "assessment_id": int(row["assessment_id"]),
            "title": row["title"] or "Assessment",
            "assessment_date": str(row["assessment_date"]) if row["assessment_date"] else None,
            "max_marks": float(row["max_marks"]) if row["max_marks"] is not None else None,
        })

    output = []
    first_id = assessments[0]["assessment_id"]
    last_id = assessments[-1]["assessment_id"]

    for student in students.values():
        cells = []
        percentages = {}
        for assessment in assessments:
            aid = assessment["assessment_id"]
            result = student["results"].get(aid)
            maximum = assessment["max_marks"]
            if result is None:
                cell = {"status": "No Result", "marks": None, "percentage": None}
            elif result["is_absent"]:
                cell = {"status": "Absent", "marks": None, "percentage": None}
            elif result["marks_obtained"] is None:
                cell = {"status": "No Result", "marks": None, "percentage": None}
            else:
                marks = result["marks_obtained"]
                percentage = (marks / maximum * 100) if maximum and maximum > 0 else None
                cell = {"status": "Present", "marks": marks, "percentage": percentage}
                percentages[aid] = percentage
            cells.append({"assessment_id": aid, **cell})

        first_pct = percentages.get(first_id)
        last_pct = percentages.get(last_id)
        if first_pct is None or last_pct is None:
            trend = {"status": "Not comparable", "delta": None}
        else:
            delta = round(last_pct - first_pct, 2)
            trend = {
                "status": "Improved" if delta > 0 else "Declined" if delta < 0 else "Stable",
                "delta": delta,
            }

        output.append({
            "student_id": student["student_id"],
            "roll_no": student["roll_no"],
            "student_name": student["student_name"],
            "results": cells,
            "trend": trend,
        })

    return {"assessments": assessments, "students": output}
