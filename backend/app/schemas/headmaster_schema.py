
from pydantic import BaseModel, Field
from typing import Literal, Optional


# =========================
# USER INFO (COMMON MODEL)
# =========================
class UserInfo(BaseModel):
    name: str = Field(default="")
    email: str = Field(default="")
    role: Literal["Headmaster", "Teacher", "Admin"] = "Headmaster"


# =========================
# 1. ASSIGNMENT REPORT
# =========================
class AssignmentReportRequest(BaseModel):
    user_info: UserInfo


# =========================
# 2. ACADEMIC ANALYTICS
# =========================
class AcademicAnalyticsRequest(BaseModel):
    target_type: Literal["school", "class", "student"]

    scope: Literal["single_subject", "all_subjects"] = "all_subjects"

    # Class / Student filters
    class_name: Optional[str] = Field(default=None)
    section_name: Optional[str] = Field(default=None)

    # Individual student filter
    roll_no: Optional[str] = Field(default=None)

    # Subject filter
    subject_name: Optional[str] = Field(default=None)

    # Optional assessment filter
    assessment_id: Optional[int] = Field(default=None, gt=0)

    # Optional academic year filter
    academic_year: Optional[str] = Field(default=None)

    user_info: UserInfo


# =========================
# 3. TEACHER PERFORMANCE
# =========================
class TeacherPerformanceRequest(BaseModel):
    user_info: UserInfo


# =========================
# 4. TRANSLATE
# =========================
from typing import Union, List


class TranslateRequest(BaseModel):
    text: Union[str, List[str]]
    target_language: str = Field(..., min_length=2, max_length=50)
    user_info: UserInfo
