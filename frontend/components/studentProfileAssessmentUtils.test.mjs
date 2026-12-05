import assert from "node:assert/strict";
import test from "node:test";
import {
  getAssessmentPercentage,
  getAssessmentResultStatus,
  getAssessmentTypeLabel,
  getFormalAssessmentStatusLabel,
  getValidAttempts,
  isFormalAssessment,
  summarizeFormalAssessments,
} from "./studentProfileAssessmentUtils.mjs";

test("classifies formal records from SGS exam linkage and keeps raw types", () => {
  const pt4 = {
    assessment_type: "PT4",
    exam_id: 44,
    report_category: "EXAM",
  };
  const weeklyTest = {
    assessment_type: "CT",
    exam_id: null,
    report_category: "CT",
  };
  const unclassifiedExam = {
    assessment_type: "",
    exam_id: 45,
    report_category: "EXAM",
  };
  const historicalRecord = {
    assessment_type: "",
    exam_id: null,
    report_category: "HISTORICAL",
  };

  assert.equal(isFormalAssessment(pt4), true);
  assert.equal(getAssessmentTypeLabel(pt4), "PT4");
  assert.equal(isFormalAssessment(weeklyTest), false);
  assert.equal(getAssessmentTypeLabel(weeklyTest), "CT");
  assert.equal(isFormalAssessment(historicalRecord), false);
  assert.equal(getAssessmentTypeLabel(unclassifiedExam), "Unclassified formal exam");
  assert.equal(
    summarizeFormalAssessments([unclassifiedExam]).unclassifiedTypeCount,
    1,
  );
});

test("summarizes each student's real formal results without counting absences as zero", () => {
  const firstStudentHistory = [
    {
      assessment_type: "PT1",
      exam_id: 100,
      report_category: "EXAM",
      marks_obtained: 72,
      max_marks: 90,
      is_absent: false,
    },
    {
      assessment_type: "PT2",
      exam_id: 101,
      report_category: "EXAM",
      marks_obtained: null,
      max_marks: 90,
      is_absent: true,
    },
    {
      assessment_type: "CT",
      exam_id: null,
      report_category: "CT",
      marks_obtained: 8,
      max_marks: 10,
      is_absent: false,
    },
  ];
  const secondStudentHistory = [
    {
      assessment_type: "PT3",
      exam_id: 102,
      report_category: "EXAM",
      marks_obtained: null,
      max_marks: 100,
      is_absent: false,
    },
  ];

  const firstSummary = summarizeFormalAssessments(firstStudentHistory);
  const secondSummary = summarizeFormalAssessments(secondStudentHistory);

  assert.equal(firstSummary.records.length, 2);
  assert.equal(firstSummary.percentage, 80);
  assert.equal(firstSummary.scoredCount, 1);
  assert.equal(firstSummary.absentCount, 1);
  assert.equal(firstSummary.missingCount, 0);
  assert.equal(firstSummary.state, "completed");
  assert.equal(
    getFormalAssessmentStatusLabel(firstSummary),
    "Results recorded",
  );

  assert.equal(secondSummary.records.length, 1);
  assert.equal(secondSummary.percentage, null);
  assert.equal(secondSummary.missingCount, 1);
  assert.equal(secondSummary.state, "incomplete");
  assert.equal(
    getFormalAssessmentStatusLabel(secondSummary),
    "Result not entered",
  );
  assert.equal(
    getAssessmentResultStatus(secondStudentHistory[0], 35).label,
    "Result not entered",
  );
});

test("retains true zero marks, excludes absent/unmarked trends, and reports no formal records", () => {
  const history = [
    {
      exam_id: 200,
      report_category: "EXAM",
      assessment_type: "PT1",
      marks_obtained: 0,
      max_marks: 50,
      is_absent: false,
    },
    {
      exam_id: 201,
      report_category: "EXAM",
      assessment_type: "PT2",
      marks_obtained: 0,
      max_marks: 50,
      is_absent: true,
    },
    {
      exam_id: 202,
      report_category: "EXAM",
      assessment_type: "PT3",
      marks_obtained: null,
      max_marks: 50,
      is_absent: false,
    },
  ];
  const summary = summarizeFormalAssessments(history);
  const validAttempts = getValidAttempts(history);
  const noFormal = summarizeFormalAssessments([
    {
      exam_id: null,
      report_category: "CT",
      assessment_type: "CT",
      marks_obtained: 7,
      max_marks: 10,
      is_absent: false,
    },
  ]);

  assert.equal(summary.percentage, 0);
  assert.equal(summary.scoredCount, 1);
  assert.equal(summary.absentCount, 1);
  assert.equal(summary.missingCount, 1);
  assert.equal(summary.state, "partial");
  assert.equal(validAttempts.length, 1);
  assert.equal(validAttempts[0].marks, 0);
  assert.equal(
    getAssessmentPercentage({ marks_obtained: 0, percentage: 98, is_absent: true }),
    null,
  );
  assert.equal(
    getAssessmentResultStatus(history[0], 35).label,
    "Fail",
  );
  assert.equal(
    getAssessmentResultStatus(
      { marks_obtained: 12, max_marks: 20, is_absent: false },
      35,
    ).label,
    "Pass",
  );
  assert.equal(noFormal.state, "no-records");
  assert.equal(noFormal.percentage, null);
  assert.equal(
    getFormalAssessmentStatusLabel(noFormal),
    "No exam-linked results recorded",
  );
});
