export function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

export function round(value, digits = 3) {
  return Number(value.toFixed(digits));
}

export const EVIDENCE_GRADES = ['A', 'B', 'C', 'D', 'E', 'F'];

export const EVIDENCE_GRADE_SCORES = {
  A: 1,
  B: 0.85,
  C: 0.7,
  D: 0.55,
  E: 0.4,
  F: 0.25
};

export const GRADE_COLORS = {
  A: '#15735f',
  B: '#4f9468',
  C: '#c4a13f',
  D: '#c4743d',
  E: '#ad565f',
  F: '#8d2937'
};

export const VALIDATION_TYPE_SCORES = {
  clinical_study_multisite: 1,
  clinical_study_single_site: 0.85,
  benchmark: 0.72,
  vignette_study: 0.6,
  simulation_study: 0.5,
  internal_test: 0.4
};

export const VALIDATION_TYPE_LABELS = {
  clinical_study_multisite: 'Clinical study (multisite)',
  clinical_study_single_site: 'Clinical study (single site)',
  benchmark: 'Benchmark study',
  vignette_study: 'Vignette study',
  simulation_study: 'Simulation study',
  internal_test: 'Internal test'
};

const VALIDATION_TYPE_ALIASES = {
  clinical_study_multisite: 'clinical_study_multisite',
  clinicalstudymultisite: 'clinical_study_multisite',
  'clinical study multisite': 'clinical_study_multisite',
  'clinical study (multisite)': 'clinical_study_multisite',
  prospective_clinical_study: 'clinical_study_multisite',
  prospective_clinical: 'clinical_study_multisite',
  external_prospective: 'clinical_study_multisite',
  clinical_study_single_site: 'clinical_study_single_site',
  clinicalstudysinglesite: 'clinical_study_single_site',
  'clinical study single site': 'clinical_study_single_site',
  'clinical study (single site)': 'clinical_study_single_site',
  retrospective_clinical_study: 'clinical_study_single_site',
  retrospective_clinical: 'clinical_study_single_site',
  external_retrospective: 'clinical_study_single_site',
  benchmark: 'benchmark',
  benchmark_study: 'benchmark',
  internal_multisite: 'benchmark',
  vignette_study: 'vignette_study',
  vignette: 'vignette_study',
  internal_single_site: 'vignette_study',
  simulation_study: 'simulation_study',
  simulation: 'simulation_study',
  limited_pilot: 'simulation_study',
  internal_test: 'internal_test',
  internal: 'internal_test'
};

const PERFORMANCE_THRESHOLDS = [
  { min: 0.9, grade: 'A' },
  { min: 0.8, grade: 'B' },
  { min: 0.7, grade: 'C' },
  { min: 0.6, grade: 'D' },
  { min: 0.5, grade: 'E' },
  { min: 0, grade: 'F' }
];

const EVIDENCE_THRESHOLDS = [
  { min: 0.9, grade: 'A' },
  { min: 0.8, grade: 'B' },
  { min: 0.68, grade: 'C' },
  { min: 0.56, grade: 'D' },
  { min: 0.44, grade: 'E' },
  { min: 0, grade: 'F' }
];

const OVERALL_THRESHOLDS = [
  { min: 0.88, grade: 'A' },
  { min: 0.76, grade: 'B' },
  { min: 0.64, grade: 'C' },
  { min: 0.52, grade: 'D' },
  { min: 0.4, grade: 'E' },
  { min: 0, grade: 'F' }
];

function scoreToGradeWithThresholds(score, thresholds) {
  if (!Number.isFinite(score)) {
    return null;
  }
  const bounded = clamp(score, 0, 1);
  const match = thresholds.find((entry) => bounded >= entry.min);
  return match ? match.grade : 'F';
}

function normalizedValidationAliasKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

export function normalizeValidationType(value) {
  if (!value) {
    return null;
  }
  const raw = String(value).trim();
  if (!raw) {
    return null;
  }
  if (Object.prototype.hasOwnProperty.call(VALIDATION_TYPE_SCORES, raw)) {
    return raw;
  }

  const spaced = normalizedValidationAliasKey(raw);
  const underscored = spaced.replace(/\s+/g, '_');
  const compact = spaced.replace(/\s+/g, '');
  return (
    VALIDATION_TYPE_ALIASES[raw] ||
    VALIDATION_TYPE_ALIASES[underscored] ||
    VALIDATION_TYPE_ALIASES[spaced] ||
    VALIDATION_TYPE_ALIASES[compact] ||
    null
  );
}

export function validationTypeUsesSites(validationType) {
  return validationType === 'clinical_study_multisite' || validationType === 'clinical_study_single_site';
}

export function inferValidationTypeFromEvidenceGrade(evidenceGrade) {
  if (evidenceGrade === 'A') {
    return 'clinical_study_multisite';
  }
  if (evidenceGrade === 'B') {
    return 'clinical_study_single_site';
  }
  if (evidenceGrade === 'C') {
    return 'benchmark';
  }
  if (evidenceGrade === 'D') {
    return 'vignette_study';
  }
  if (evidenceGrade === 'E') {
    return 'simulation_study';
  }
  if (evidenceGrade === 'F') {
    return 'internal_test';
  }
  return null;
}

export function estimateStudyCountFromSampleSize(nSamples, validationType = 'benchmark') {
  if (!Number.isFinite(nSamples) || nSamples <= 0) {
    return null;
  }
  const divisor = validationTypeUsesSites(validationType) ? 260 : 360;
  return Math.max(1, Math.min(18, Math.round(nSamples / divisor)));
}

export function estimatePeerReviewedStudyCount({ n_studies, validation_type }) {
  if (!Number.isFinite(n_studies) || n_studies <= 0) {
    return null;
  }
  const ratioByType = {
    clinical_study_multisite: 0.88,
    clinical_study_single_site: 0.8,
    benchmark: 0.68,
    vignette_study: 0.56,
    simulation_study: 0.44,
    internal_test: 0.32
  };
  const ratio = ratioByType[validation_type] ?? 0.5;
  return Math.max(0, Math.min(Math.round(n_studies), Math.round(n_studies * ratio)));
}

function studyCountScore(nStudies) {
  if (!Number.isFinite(nStudies) || nStudies <= 0) {
    return 0.3;
  }
  if (nStudies >= 12) {
    return 1;
  }
  if (nStudies >= 8) {
    return 0.9;
  }
  if (nStudies >= 5) {
    return 0.78;
  }
  if (nStudies >= 3) {
    return 0.64;
  }
  return 0.5;
}

function siteCountScore(nSites, validationType) {
  if (!validationTypeUsesSites(validationType)) {
    return 0.65;
  }
  if (!Number.isFinite(nSites) || nSites <= 0) {
    return 0.35;
  }
  if (nSites >= 20) {
    return 1;
  }
  if (nSites >= 10) {
    return 0.86;
  }
  if (nSites >= 5) {
    return 0.72;
  }
  if (nSites >= 2) {
    return 0.58;
  }
  return 0.45;
}

function peerReviewedScore(peerReviewedStudies, nStudies) {
  if (!Number.isFinite(nStudies) || nStudies <= 0) {
    return 0.35;
  }
  const boundedPeer = clamp(
    Number.isFinite(peerReviewedStudies) ? peerReviewedStudies : 0,
    0,
    nStudies
  );
  const ratio = boundedPeer / nStudies;
  const volumeBonus = nStudies >= 8 ? 0.08 : nStudies >= 4 ? 0.04 : 0;
  return clamp(0.4 + 0.6 * ratio + volumeBonus, 0, 1);
}

function studySizeScore(nSamples) {
  if (!Number.isFinite(nSamples) || nSamples <= 0) {
    return 0.28;
  }
  if (nSamples >= 3000) {
    return 1;
  }
  if (nSamples >= 1800) {
    return 0.9;
  }
  if (nSamples >= 900) {
    return 0.78;
  }
  if (nSamples >= 400) {
    return 0.64;
  }
  if (nSamples >= 150) {
    return 0.5;
  }
  if (nSamples >= 50) {
    return 0.38;
  }
  return 0.26;
}

export function evidenceSignalFromInputs({
  validation_type,
  n_studies,
  n_sites,
  peer_reviewed_studies,
  n_samples
}) {
  const normalizedValidationType = normalizeValidationType(validation_type) || 'internal_test';
  const normalizedStudies = Number.isFinite(n_studies) ? Math.max(1, Math.round(n_studies)) : null;
  const studies =
    normalizedStudies ??
    estimateStudyCountFromSampleSize(n_samples, normalizedValidationType) ??
    1;
  const peerReviewed =
    Number.isFinite(peer_reviewed_studies)
      ? clamp(Math.round(peer_reviewed_studies), 0, studies)
      : estimatePeerReviewedStudyCount({
          n_studies: studies,
          validation_type: normalizedValidationType
        }) ?? 0;

  const typeScore = VALIDATION_TYPE_SCORES[normalizedValidationType] ?? 0.4;
  const studiesScore = studyCountScore(studies);
  const sitesScore = siteCountScore(n_sites, normalizedValidationType);
  const peerScore = peerReviewedScore(peerReviewed, studies);
  const sizeScore = studySizeScore(n_samples);

  return {
    validation_type: normalizedValidationType,
    n_studies: studies,
    peer_reviewed_studies: peerReviewed,
    score: clamp(
      0.33 * typeScore +
        0.17 * studiesScore +
        0.12 * sitesScore +
        0.18 * peerScore +
        0.2 * sizeScore,
      0,
      1
    )
  };
}

export function deriveEvidenceGrade({
  validation_type,
  n_studies,
  n_sites,
  peer_reviewed_studies,
  n_samples,
  prevalence_score,
  task_mode,
  chapter_no,
  rareIsland
}) {
  const signal = evidenceSignalFromInputs({
    validation_type,
    n_studies,
    n_sites,
    peer_reviewed_studies,
    n_samples
  });

  let score = signal.score;
  if (Number.isFinite(prevalence_score) && prevalence_score < 0.15 && !rareIsland) {
    score -= 0.05;
  }
  if (chapter_no === '06' && task_mode === 'Clinician Facing CDSS') {
    score -= 0.04;
  }
  return scoreToGradeWithThresholds(clamp(score, 0, 1), EVIDENCE_THRESHOLDS);
}

export function isEvidenceWeakGrade(grade) {
  return grade === 'D' || grade === 'E' || grade === 'F';
}

export function performanceGradeFromPerf(perf) {
  return scoreToGradeWithThresholds(perf, PERFORMANCE_THRESHOLDS);
}

export function performanceLabelWithValue(perf, digits = 3) {
  const grade = performanceGradeFromPerf(perf);
  if (!grade || !Number.isFinite(perf)) {
    return 'No performance data';
  }
  return `${grade} (${clamp(perf, 0, 1).toFixed(digits)})`;
}

export function intendedUseScoreFromRow(metricRow) {
  if (!metricRow) {
    return 0;
  }
  if (metricRow.intended_use_level === 'in_scope') {
    return 1;
  }
  if (metricRow.intended_use_level === 'partially_in_scope') {
    return 0.6;
  }
  return 0;
}

export function overallScoreFromRow(metricRow) {
  if (!metricRow || !Number.isFinite(metricRow.perf) || !metricRow.evidence_grade) {
    return null;
  }

  const perf = clamp(metricRow.perf, 0, 1);
  const performanceGrade = performanceGradeFromPerf(perf);
  const performanceScore = EVIDENCE_GRADE_SCORES[performanceGrade] ?? 0.25;
  const evidenceScore = EVIDENCE_GRADE_SCORES[metricRow.evidence_grade] ?? 0.25;
  const intendedUseScore = intendedUseScoreFromRow(metricRow);

  return clamp(
    0.35 * performanceScore +
      0.2 * perf +
      0.3 * evidenceScore +
      0.15 * intendedUseScore,
    0,
    1
  );
}

export function overallGradeFromRow(metricRow) {
  const score = overallScoreFromRow(metricRow);
  if (!Number.isFinite(score)) {
    return null;
  }
  return {
    grade: scoreToGradeWithThresholds(score, OVERALL_THRESHOLDS),
    score: round(score, 3)
  };
}
