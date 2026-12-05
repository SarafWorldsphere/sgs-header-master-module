function toNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function isFormalAssessment(assessment) {
  const category = String(assessment?.report_category || "")
    .trim()
    .toUpperCase();
  return (
    category === "EXAM" ||
    (assessment?.exam_id !== null && assessment?.exam_id !== undefined)
  );
}

export function getAssessmentTypeLabel(assessment) {
  const assessmentType = String(assessment?.assessment_type || "").trim();
  if (assessmentType) return assessmentType;
  if (isFormalAssessment(assessment)) return "Unclassified formal exam";

  const category = String(assessment?.report_category || "")
    .trim()
    .toUpperCase();
  if (category === "CT") return "CT / weekly test";
  if (category === "HISTORICAL") return "Historical assessment";
  return "Unclassified assessment";
}

export function getAssessmentPercentage(assessment) {
  if (assessment?.is_absent === true) return null;

  const storedPercentage = toNumber(assessment?.percentage);
  if (storedPercentage !== null) return storedPercentage;

  const marks = toNumber(assessment?.marks_obtained);
  const maximum = toNumber(assessment?.max_marks);
  if (marks === null || maximum === null || maximum <= 0) return null;
  return (marks / maximum) * 100;
}

export function getValidAttempts(assessments) {
  return assessments
    .filter((assessment) => assessment.is_absent !== true)
    .map((assessment) => ({
      ...assessment,
      calculatedPercentage: getAssessmentPercentage(assessment),
      marks: toNumber(assessment.marks_obtained),
      maximum: toNumber(assessment.max_marks),
    }))
    .filter(
      (assessment) =>
        assessment.calculatedPercentage !== null &&
        assessment.marks !== null &&
        assessment.maximum !== null &&
        assessment.maximum > 0,
    );
}

export function getAssessmentResultStatus(assessment, passPercentage) {
  if (assessment?.is_absent === true) {
    return { label: "Absent", kind: "absent" };
  }

  const marks = toNumber(assessment?.marks_obtained);
  if (marks === null) {
    return { label: "Result not entered", kind: "missing" };
  }

  const maximum = toNumber(assessment?.max_marks);
  if (maximum === null || maximum <= 0) {
    return { label: "Maximum marks unavailable", kind: "unclassified" };
  }

  const percentage = (marks / maximum) * 100;
  return percentage >= passPercentage
    ? { label: "Pass", kind: "pass" }
    : { label: "Fail", kind: "fail" };
}

export function summarizeFormalAssessments(assessments) {
  const records = assessments.filter(isFormalAssessment);
  const scored = records.filter((assessment) => {
    if (assessment.is_absent === true) return false;
    const marks = toNumber(assessment.marks_obtained);
    const maximum = toNumber(assessment.max_marks);
    return marks !== null && maximum !== null && maximum > 0;
  });
  const absentCount = records.filter(
    (assessment) => assessment.is_absent === true,
  ).length;
  const missingCount = records.filter(
    (assessment) =>
      assessment.is_absent !== true &&
      toNumber(assessment.marks_obtained) === null,
  ).length;
  const maximumUnavailableCount = records.filter((assessment) => {
    if (assessment.is_absent === true) return false;
    const marks = toNumber(assessment.marks_obtained);
    const maximum = toNumber(assessment.max_marks);
    return marks !== null && (maximum === null || maximum <= 0);
  }).length;
  const unclassifiedTypeCount = records.filter(
    (assessment) => !String(assessment.assessment_type || "").trim(),
  ).length;
  const totalMarks = scored.reduce(
    (total, assessment) => total + toNumber(assessment.marks_obtained),
    0,
  );
  const totalMaximum = scored.reduce(
    (total, assessment) => total + toNumber(assessment.max_marks),
    0,
  );

  let state = "completed";
  if (records.length === 0) {
    state = "no-records";
  } else if (absentCount === records.length) {
    state = "all-absent";
  } else if (missingCount > 0 || maximumUnavailableCount > 0) {
    state = scored.length > 0 || absentCount > 0 ? "partial" : "incomplete";
  }

  return {
    records,
    state,
    scoredCount: scored.length,
    absentCount,
    missingCount,
    maximumUnavailableCount,
    unclassifiedTypeCount,
    percentage: totalMaximum > 0 ? (totalMarks / totalMaximum) * 100 : null,
  };
}

export function getFormalAssessmentStatusLabel(summary) {
  switch (summary.state) {
    case "no-records":
      return "No exam-linked results recorded";
    case "all-absent":
      return "All recorded formal attempts are marked absent";
    case "partial":
      return "Partial results recorded";
    case "incomplete":
      return summary.missingCount > 0
        ? "Result not entered"
        : "Assessment data incomplete";
    default:
      return "Results recorded";
  }
}
