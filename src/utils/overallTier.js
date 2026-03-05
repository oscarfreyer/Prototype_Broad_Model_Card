import { GRADE_COLORS, overallGradeFromRow } from './grading.js';

const NO_DATA = {
  id: 'NO_DATA',
  grade: null,
  label: 'No overall score',
  color: '#d8dde4',
  score: null,
  reason: 'no_data'
};

function noOverallScore(reason) {
  return {
    ...NO_DATA,
    reason
  };
}

export function getOverallTier(metricRow) {
  if (!metricRow) {
    return noOverallScore('no_data');
  }

  if (metricRow.intended_use_level === 'out_of_scope' || metricRow.in_intended_use === false) {
    return noOverallScore('out_of_scope');
  }

  if (!metricRow.evidence_grade) {
    return noOverallScore('no_evidence_data');
  }

  if (!Number.isFinite(metricRow.perf)) {
    return noOverallScore('no_performance_data');
  }

  const overall = overallGradeFromRow(metricRow);
  if (!overall) {
    return noOverallScore('no_data');
  }

  return {
    id: overall.grade,
    grade: overall.grade,
    label: overall.grade,
    color: GRADE_COLORS[overall.grade] || '#d8dde4',
    score: overall.score,
    reason: null
  };
}
