import json
import re
from sqlalchemy import text
from sqlalchemy.orm import Session
from decimal import Decimal
from fastapi import HTTPException
from saraswati_tenant.context import current_school
from app.ai_config import GeminiService
from app.utils.ai_tracker import log_ai_usage

# ==================================================
# Helper: Clean AI Text
# ==================================================
def clean_ai_text(text: str):
    return re.sub(r"(\$\$|\$|```|\\\(|\\\)|\\\[|\\\])", "", text or "").strip()



# ==================================================
# 1. ASSIGNMENT REPORT
# ==================================================
def get_assignment_report(db: Session, data: dict, user_info: dict):


    result = db.execute(text("""
        SELECT 
            COUNT(*) AS total_assigned,
            SUM(CASE WHEN marks_obtained IS NOT NULL THEN 1 ELSE 0 END) AS completed,
            SUM(CASE WHEN marks_obtained IS NULL OR is_absent = true THEN 1 ELSE 0 END) AS missing
        FROM assessment_results
    """)).mappings().first()

    prompt = f"""
You are SGS AI Executive Assistant for the Headmaster.

Review the following school-wide assignment statistics.

School Data:

{json.dumps(dict(result or {}))}

Prepare a concise executive report.

Include:

- Overall completion status.
- Key concerns requiring intervention.
- Recommended administrative action.

IMPORTANT FORMAT RULES:

- Maximum 3 bullet points.
- Professional tone.
- Plain text only.
- No Markdown.
- No tables.
- No HTML.
- No code blocks.
- No LaTeX.
"""

    ai_result = GeminiService.generate_content(prompt)
    log_ai_usage(
    db=db,
    user_info=user_info,
    module_name="Headmaster Dashboard",
    feature_name="School-Wide Assignment Report",
    usage_metadata=ai_result.get("usage", {}),
)

    return {
        "report": clean_ai_text(ai_result.get("text", ""))
    }


# ==================================================
# NEW: GET CLASS & SECTION METADATA
# ==================================================
def get_class_student_count(
    db: Session,
    class_name: str | None,
    section_name: str,
    class_id: int | None = None,
):
    try:
        tenant_id = current_school().tenant_id
        class_filter = "AND c.class_id = :class_id" if class_id is not None else (
            "AND LOWER(TRIM(c.class_name)) = LOWER(TRIM(:class_name))"
        )
        params = {
            "tenant_id": tenant_id,
            "section_name": section_name,
        }
        if class_id is not None:
            params["class_id"] = class_id
        else:
            params["class_name"] = class_name

        count = db.execute(
            text("""
                SELECT COUNT(DISTINCT s.student_id)
                FROM public.student_master s
                WHERE s.tenant_id = :tenant_id
                  AND s.record_status = 'Active'
                  AND s.is_active = TRUE
                  AND EXISTS (
                      SELECT 1
                      FROM public.class_master c
                      WHERE c.tenant_id = s.tenant_id
                        AND c.class_id = s.class_id
                        AND c.record_status = 'Active'
                        AND LOWER(TRIM(c.section_name)) =
                            LOWER(TRIM(:section_name))
                        {class_filter}
                        AND (
                            LOWER(TRIM(s.section)) =
                                LOWER(TRIM(c.section_name))
                            OR (
                                NULLIF(TRIM(s.section), '') IS NULL
                                AND (
                                    SELECT COUNT(DISTINCT NULLIF(TRIM(cm.section_name), ''))
                                    FROM public.class_master cm
                                    WHERE cm.tenant_id = s.tenant_id
                                      AND cm.class_id = s.class_id
                                      AND cm.record_status = 'Active'
                                ) = 1
                            )
                        )
                  )
            """.format(class_filter=class_filter)),
            params
        ).scalar()

        return {"total_students": int(count or 0)}

    except Exception as e:
        print("Academic student count error:", str(e))
        raise


# ==================================================
# HELPER: PASS THRESHOLD
# ==================================================

def get_pass_threshold(max_marks):
    if max_marks is None:
        return None

    thresholds = {
        25.0: 8.75,
        50.0: 17.5,
        80.0: 27.5,
        100.0: 33.3
    }

    return thresholds.get(float(max_marks))


# ==================================================
# 2. ACADEMIC ANALYTICS
# ==================================================

def get_academic_analytics(db: Session, payload: dict, user_info: dict):

    target_type = payload.get("target_type")
    scope = payload.get("scope", "all_subjects")

    class_name = payload.get("class_name")
    class_id = payload.get("class_id")
    section_name = payload.get("section_name")
    roll_no = payload.get("roll_no")
    subject_name = payload.get("subject_name")
    assessment_id = payload.get("assessment_id")

    # -------------------------------
    # VALIDATION
    # -------------------------------

    if target_type not in {"school", "class", "student"}:
        raise HTTPException(status_code=400, detail="Invalid target_type")

    if scope not in {"all_subjects", "single_subject"}:
        raise HTTPException(status_code=400, detail="Invalid subject scope")

    if target_type in {"class", "student"} and not (class_id or class_name):
        raise HTTPException(status_code=400, detail="class_id is required")

    if target_type == "student" and (not section_name or not roll_no):
        raise HTTPException(
            status_code=400,
            detail="section_name and roll_no are required for student analysis"
        )

    if scope == "single_subject" and not subject_name:
        raise HTTPException(
            status_code=400,
            detail="subject_name is required for single subject analysis"
        )

    # -------------------------------
    # TENANT
    # -------------------------------

    try:
        tenant_id = current_school().tenant_id
    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Unable to identify the current school"
        )

    # -------------------------------
    # FETCH EVALUATED RESULTS
    # -------------------------------

    query = text("""
        SELECT
            ar.result_id,
            ar.assessment_id,
            ar.student_id,
            ar.roll_number,
            ar.student_name,
            ar.marks_obtained,
            ar.percentage,

            a.title AS assessment_title,
            a.assessment_type,

            COALESCE(
                NULLIF(TRIM(a.subject), ''),
                CASE
                    WHEN a.title ILIKE '%Mathematics%' THEN 'Mathematics'
                    WHEN a.title ILIKE '%Social Studies%' THEN 'Social Studies'
                    WHEN a.title ILIKE '%Social Science%' THEN 'Social Science'
                    WHEN a.title ILIKE '%Biological Science%' THEN 'Biological Science'
                    WHEN a.title ILIKE '%Science%' THEN 'Science'
                    WHEN a.title ILIKE '%English%' THEN 'English'
                    WHEN a.title ILIKE '%Hindi%' THEN 'Hindi'
                    ELSE 'Unspecified'
                END
            ) AS subject,

            a.assessment_date,
            a.max_marks,
            a.seq_no,

            s.full_name,
            s.roll_no,
            c.class_name,
            c.section_name

        FROM public.assessment_results ar

        JOIN public.assessments a
            ON a.assessment_id = ar.assessment_id
           AND a.tenant_id = ar.tenant_id

        JOIN public.student_master s
            ON s.student_id = ar.student_id
           AND s.tenant_id = ar.tenant_id

        LEFT JOIN LATERAL (
            SELECT
                MIN(cm.class_name) AS class_name,
                CASE
                    WHEN NULLIF(TRIM(s.section), '') IS NOT NULL THEN
                        MIN(NULLIF(TRIM(cm.section_name), '')) FILTER (
                            WHERE LOWER(TRIM(cm.section_name)) =
                                  LOWER(TRIM(s.section))
                        )
                    WHEN COUNT(DISTINCT NULLIF(TRIM(cm.section_name), '')) = 1 THEN
                        MIN(NULLIF(TRIM(cm.section_name), ''))
                    ELSE NULL
                END AS section_name
            FROM public.class_master cm
            WHERE cm.tenant_id = s.tenant_id
              AND cm.class_id = s.class_id
              AND cm.record_status = 'Active'
        ) c ON TRUE

        WHERE ar.tenant_id = :tenant_id

          AND ar.record_status = 'Active'
          AND a.record_status = 'Active'
          AND s.record_status = 'Active'
          AND s.is_active = TRUE

          AND ar.is_absent = FALSE
          AND ar.marks_obtained IS NOT NULL

          AND (
              a.class_id IS NULL
              OR a.class_id = s.class_id
          )

          AND (
              a.section IS NULL
              OR TRIM(a.section) = ''
              OR (
                  c.section_name IS NOT NULL
                  AND LOWER(TRIM(a.section)) = LOWER(TRIM(c.section_name))
              )
          )

          AND (
              CAST(:class_name AS TEXT) IS NULL
              OR LOWER(TRIM(c.class_name)) =
                 LOWER(TRIM(CAST(:class_name AS TEXT)))
          )
          AND (
              CAST(:class_id AS BIGINT) IS NULL
              OR s.class_id = CAST(:class_id AS BIGINT)
          )

          AND (
              CAST(:section_name AS TEXT) IS NULL
              OR LOWER(TRIM(c.section_name)) =
                 LOWER(TRIM(CAST(:section_name AS TEXT)))
          )

          AND (
              CAST(:roll_no AS TEXT) IS NULL
              OR TRIM(s.roll_no) = TRIM(CAST(:roll_no AS TEXT))
          )

          AND (
              CAST(:subject_name AS TEXT) IS NULL
              OR LOWER(TRIM(COALESCE(
                  NULLIF(TRIM(a.subject), ''),
                  CASE
                      WHEN a.title ILIKE '%Mathematics%' THEN 'Mathematics'
                      WHEN a.title ILIKE '%Social Studies%' THEN 'Social Studies'
                      WHEN a.title ILIKE '%Social Science%' THEN 'Social Science'
                      WHEN a.title ILIKE '%Biological Science%' THEN 'Biological Science'
                      WHEN a.title ILIKE '%Science%' THEN 'Science'
                      WHEN a.title ILIKE '%English%' THEN 'English'
                      WHEN a.title ILIKE '%Hindi%' THEN 'Hindi'
                      ELSE 'Unspecified'
                  END
              ))) = LOWER(TRIM(CAST(:subject_name AS TEXT)))
          )

          AND (
              CAST(:assessment_id AS BIGINT) IS NULL
              OR a.assessment_id = CAST(:assessment_id AS BIGINT)
          )

        ORDER BY
            a.assessment_date NULLS LAST,
            a.seq_no NULLS LAST,
            a.assessment_id,
            s.full_name
    """)

    rows = db.execute(
        query,
        {
            "tenant_id": tenant_id,
            "class_name": class_name if target_type != "school" else None,
            "class_id": class_id if target_type != "school" else None,
            "section_name": (
                section_name
                if target_type in {"class", "student"}
                else None
            ),
            "roll_no": roll_no if target_type == "student" else None,
            "subject_name": subject_name if scope == "single_subject" else None,
            "assessment_id": assessment_id,
        }
    ).mappings().all()

    # -------------------------------
    # NO DATA
    # -------------------------------

    if not rows:
        return {
            "success": True,
            "target_type": target_type,
            "scope": scope,
            "filters": payload,
            "summary": {
                "students_analysed": 0,
                "overall_average": 0,
                "pass_count": 0,
                "fail_count": 0,
                "pass_percentage": 0,
                "fail_percentage": 0,
                "evaluated_results": 0
            },
            "subject_performance": [],
            "class_performance": [],
            "section_performance": [],
            "assessment_trend": [],
            "student_results": [],
            "student_subject_results": [],
            "ai_report": {},
            "message": "No academic data found for the selected criteria"
        }

    # -------------------------------
    # NORMALIZE RESULTS
    # -------------------------------

    evaluated = []

    for row in rows:
        item = dict(row)

        marks = float(item["marks_obtained"])
        maximum = float(item["max_marks"])

        if maximum <= 0:
            continue

        threshold = get_pass_threshold(maximum)

        item["marks_obtained"] = marks
        item["max_marks"] = maximum
        item["percentage"] = round((marks / maximum) * 100, 2)
        item["pass_threshold"] = threshold

        if threshold is None:
            item["result_status"] = "unclassified"
        elif marks >= threshold:
            item["result_status"] = "pass"
        else:
            item["result_status"] = "fail"

        evaluated.append(item)

    if not evaluated:
        return {
            "success": True,
            "target_type": target_type,
            "scope": scope,
            "filters": payload,
            "summary": {
                "students_analysed": 0,
                "overall_average": 0,
                "pass_count": 0,
                "fail_count": 0,
                "pass_percentage": 0,
                "fail_percentage": 0,
                "evaluated_results": 0
            },
            "subject_performance": [],
            "class_performance": [],
            "section_performance": [],
            "assessment_trend": [],
            "student_results": [],
            "student_subject_results": [],
            "ai_report": {},
            "message": "No valid evaluated marks found"
        }

    # -------------------------------
    # AGGREGATION HELPERS
    # -------------------------------

    def summarize(items):
        total_marks = sum(x["marks_obtained"] for x in items)
        total_maximum = sum(x["max_marks"] for x in items)

        passed = sum(1 for x in items if x["result_status"] == "pass")
        failed = sum(1 for x in items if x["result_status"] == "fail")

        classified = passed + failed

        return {
            "evaluated_results": len(items),
            "overall_average": round(
                (total_marks / total_maximum) * 100, 2
            ) if total_maximum else 0,
            "pass_count": passed,
            "fail_count": failed,
            "pass_percentage": round(
                passed / classified * 100, 2
            ) if classified else 0,
            "fail_percentage": round(
                failed / classified * 100, 2
            ) if classified else 0
        }

    def group_and_summarize(items, key):
        groups = {}

        for item in items:
            group_value = item.get(key) or "Unspecified"
            groups.setdefault(group_value, []).append(item)

        output = []

        for name, group_items in groups.items():
            result = summarize(group_items)
            result["name"] = name
            result["students_analysed"] = len({
                x["student_id"] for x in group_items
            })
            output.append(result)

        return sorted(output, key=lambda x: str(x["name"]).lower())

    # -------------------------------
    # OVERALL SUMMARY
    # -------------------------------

    summary = summarize(evaluated)

    summary["students_analysed"] = len({
        x["student_id"] for x in evaluated
    })

    # -------------------------------
    # SUBJECT PERFORMANCE
    # -------------------------------

    subject_performance = group_and_summarize(
        evaluated,
        "subject"
    )

    # -------------------------------
    # CLASS PERFORMANCE
    # -------------------------------

    class_performance = []

    if target_type == "school":
        class_performance = group_and_summarize(
            evaluated,
            "class_name"
        )

    # -------------------------------
    # SECTION PERFORMANCE
    # -------------------------------

    section_performance = []

    if target_type == "class" and not section_name:
        section_performance = group_and_summarize(
            evaluated,
            "section_name"
        )

    # -------------------------------
    # ASSESSMENT TREND
    # -------------------------------

    assessment_groups = {}

    for item in evaluated:
        assessment_groups.setdefault(
            item["assessment_id"], []
        ).append(item)

    assessment_trend = []

    for assessment_key, group_items in assessment_groups.items():
        first = group_items[0]
        result = summarize(group_items)

        result.update({
            "assessment_id": assessment_key,
            "assessment_title": first["assessment_title"],
            "assessment_type": first["assessment_type"],
            "subject": first["subject"],
            "assessment_date": first["assessment_date"],
            "max_marks": first["max_marks"],
            "seq_no": first["seq_no"]
        })

        assessment_trend.append(result)

    assessment_trend.sort(
        key=lambda x: (
            x["assessment_date"] is None,
            x["assessment_date"] or "",
            x["seq_no"] is None,
            x["seq_no"] or 0,
            x["assessment_id"]
        )
    )

    # -------------------------------
    # STUDENT RESULTS
    # -------------------------------

    student_results = []

    if target_type in {"class", "student"}:
        student_groups = {}

        for item in evaluated:
            student_groups.setdefault(
                item["student_id"], []
            ).append(item)

        for student_id, group_items in student_groups.items():
            first = group_items[0]
            result = summarize(group_items)

            result.update({
                "student_id": student_id,
                "student_name": first["full_name"] or first["student_name"],
                "roll_no": first["roll_no"],
                "class_name": first["class_name"],
                "section_name": first["section_name"]
            })

            student_results.append(result)

        student_results.sort(
            key=lambda x: (
                x["overall_average"],
                str(x["student_name"]).lower()
            )
        )

    # -------------------------------
    # STUDENT SUBJECT DETAILS
    # -------------------------------

    student_subject_results = []

    if target_type == "student":
        student_subject_results = group_and_summarize(
            evaluated,
            "subject"
        )

    # -------------------------------
    # AI REPORT
    # -------------------------------

    ai_report = {}

    ai_context = {
        "target_type": target_type,
        "filters": {
            "class_name": class_name,
            "section_name": section_name,
            "roll_no": roll_no,
            "subject_name": subject_name,
            "class_id": class_id,
            "assessment_id": assessment_id
        },
        "summary": summary,
        "subject_performance": subject_performance,
        "class_performance": class_performance,
        "section_performance": section_performance,
        "assessment_trend": assessment_trend,
        "student_results": student_results[:20]
    }

    try:
        prompt = f"""
You are an academic analytics assistant for a school Headmaster.

Analyze only the actual data provided below.

DATA:
{json.dumps(ai_context, default=str, ensure_ascii=False)}

Return valid JSON with exactly these keys:
{{
    "trend": "",
    "strengths": "",
    "weaknesses": "",
    "recommendations": ""
}}

Rules:
- Do not invent students, marks, subjects, or statistics.
- Mention only findings supported by the supplied data.
- If data is insufficient for a conclusion, say so.
- Provide practical recommendations.
- Use professional, concise language.
- Return JSON only.
"""

        ai_result = GeminiService.generate_content(prompt)

        log_ai_usage(
            db=db,
            user_info=user_info,
            module_name="Headmaster Dashboard",
            feature_name="Academic Analytics",
            usage_metadata=ai_result.get("usage", {})
        )

        ai_text = clean_ai_text(ai_result.get("text", ""))
        ai_report = json.loads(ai_text)

        expected_keys = {
            "trend",
            "strengths",
            "weaknesses",
            "recommendations"
        }

        ai_report = {
            key: str(ai_report.get(key, ""))
            for key in expected_keys
        }

    except Exception as e:
        print("ACADEMIC ANALYTICS AI ERROR:", str(e))

        ai_report = {
            "trend": "",
            "strengths": "",
            "weaknesses": "",
            "recommendations": "",
            "message": "Academic data retrieved, but AI analysis is unavailable"
        }

    # -------------------------------
    # FINAL RESPONSE
    # -------------------------------

    return {
        "success": True,
        "target_type": target_type,
        "scope": scope,
        "filters": {
            "class_name": class_name,
            "section_name": section_name,
            "roll_no": roll_no,
            "subject_name": subject_name,
            "assessment_id": assessment_id,
            "class_id": class_id
        },
        "summary": summary,
        "subject_performance": subject_performance,
        "class_performance": class_performance,
        "section_performance": section_performance,
        "assessment_trend": assessment_trend,
        "student_results": student_results,
        "student_subject_results": student_subject_results,
        "ai_report": ai_report
    }


    # ==================================================
# GET ACADEMIC ANALYTICS SUBJECTS
# ==================================================
def get_academic_analytics_subjects(
    db: Session,
    class_id: int | None = None,
    class_name: str | None = None,
):
    try:
        tenant_id = current_school().tenant_id

        subjects = db.execute(
            text("""
                SELECT DISTINCT TRIM(sm.subject_name) AS subject
                FROM public.subject_master sm
                JOIN public.class_master c
                  ON c.tenant_id = sm.tenant_id
                 AND c.class_id = sm.class_id
                WHERE sm.tenant_id = :tenant_id
                  AND sm.record_status = 'Active'
                  AND c.record_status = 'Active'
                  AND sm.class_id IS NOT NULL
                  AND NULLIF(TRIM(sm.subject_name), '') IS NOT NULL
                  AND (
                      CAST(:class_id AS BIGINT) IS NULL
                      OR sm.class_id = :class_id
                  )
                  AND (
                      CAST(:class_name AS TEXT) IS NULL
                      OR LOWER(TRIM(c.class_name)) = LOWER(TRIM(:class_name))
                  )
                ORDER BY subject
            """),
            {
                "tenant_id": tenant_id,
                "class_id": class_id,
                "class_name": class_name
            }
        ).scalars().all()

        return {
            "success": True,
            "subjects": subjects
        }

    except Exception as e:
        print("Academic analytics subjects error:", str(e))
        raise
# ==================================================
# 3. TEACHER PERFORMANCE
# ==================================================
def get_teacher_performance(db: Session, data: dict, user_info: dict):


    teacher_data = db.execute(text("""
        SELECT u.full_name AS name,
               COUNT(a.assessment_id) AS assessments_created
        FROM users_masters u
        LEFT JOIN assessments a ON u.user_id::text = a.teacher_id
        GROUP BY u.full_name
        ORDER BY assessments_created DESC
    """)).mappings().all()

    prompt = f"""
You are SGS AI School Performance Advisor.

Review the following teacher performance data.

Teacher Data:

{json.dumps([dict(x) for x in teacher_data])}

Generate an executive summary.

Include:

- High-performing teachers.
- Teachers requiring support.
- Administrative recommendations.
- Professional development suggestions.

IMPORTANT FORMAT RULES:

- Maximum 4 bullet points.
- Professional tone.
- Plain text only.
- No Markdown.
- No HTML.
- No LaTeX.
"""

    ai_result = GeminiService.generate_content(prompt)
    log_ai_usage(
    db=db,
    user_info=user_info,
    module_name="Headmaster Dashboard",
    feature_name="Teacher Performance Review",
    usage_metadata=ai_result.get("usage", {}),
)

    return {
        "report": clean_ai_text(ai_result.get("text", ""))
    }
# ==================================================
# 4. TRANSLATE
# ==================================================
def translate_for_headmaster(db: Session, payload: dict, user_info: dict):

    text_value = payload.get("text")
    target_language = payload.get("target_language")

    if not text_value or not target_language:
        return {"error": "Missing parameters"}

   
    is_bulk = isinstance(text_value, list)

    if is_bulk:

        prompt = f"""
Translate the following list into {target_language}.

Rules:
- Return ONLY a JSON array.
- Keep the same order.
- Do not translate numbers.
- Do not translate emails.
- Do not translate phone numbers.
- Do not explain.

Text:
{json.dumps(text_value, ensure_ascii=False)}
"""

    else:

        prompt = f"""
Translate the following text into {target_language}.

Rules:
- Return ONLY translated text.
- Do not translate numbers.
- Do not translate emails.
- Do not translate phone numbers.
- Do not explain.

Text:
{text_value}
"""


    ai_result = GeminiService.generate_content(prompt)
    log_ai_usage(
    db=db,
    user_info=user_info,
    module_name="Headmaster Dashboard",
    feature_name="Headmaster Translator",
    usage_metadata=ai_result.get("usage", {}),
)


    translated_text = clean_ai_text(
        ai_result.get("text", "")
    )


    if is_bulk:
        try:
            translated_text = json.loads(translated_text)
        except:
            translated_text = text_value


    return {
        "original": text_value,
        "translated": translated_text,
        "target_language": target_language
    }