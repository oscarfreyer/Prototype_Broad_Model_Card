import {
  EVIDENCE_GRADE_SCORES,
  VALIDATION_TYPE_SCORES,
  deriveEvidenceGrade,
  estimatePeerReviewedStudyCount,
  estimateStudyCountFromSampleSize,
  inferValidationTypeFromEvidenceGrade,
  normalizeValidationType,
  overallGradeFromRow,
  performanceGradeFromPerf
} from '../utils/grading.js';
import { normalizePrevalenceValue } from './prevalenceTiers.js';

function resolvePublicPath(path) {
  const rawPath = String(path || '').trim();
  if (!rawPath) {
    return rawPath;
  }
  if (/^(?:[a-z]+:)?\/\//i.test(rawPath) || rawPath.startsWith('data:') || rawPath.startsWith('blob:')) {
    return rawPath;
  }
  return rawPath.replace(/^\.?\//, '');
}

const TABLES_ROOT = 'data/tables';
const ATLAS_BASE_PATH = `${TABLES_ROOT}/atlas-base.json`;
const PREVALENCE_PATH = `${TABLES_ROOT}/prevalence_by_code.json`;
const MODEL_REGISTRY_PATH = `${TABLES_ROOT}/model-registry.json`;
const AGE_ALL_VALUE = 'All ages';
const SEX_ALL_VALUE = 'All sexes';
const ETHNICITY_ALL_VALUE = 'All ethnicities';
const INTENDED_USE_OUT = 'out_of_scope';
const INTENDED_USE_PARTIAL = 'partially_in_scope';
const INTENDED_USE_IN = 'in_scope';
const DEFAULT_CONTEXT = 'Clinical';
const REQUIRED_METRIC_FIELDS = Object.freeze([
  'perf',
  'ci_low',
  'ci_high',
  'evidence_grade',
  'n_samples',
  'n_sites',
  'n_studies',
  'peer_reviewed_studies',
  'validation_type',
  'in_intended_use',
  'intended_use_coverage',
  'intended_use_level',
  'warnings'
]);
const GRADE_ORDER = Object.freeze({
  A: 6,
  B: 5,
  C: 4,
  D: 3,
  E: 2,
  F: 1
});

let tableConfigPromise = null;
const MODEL_METRICS_CACHE_LIMIT = 2;
const modelMetricsCache = new Map();

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function round(value, digits = 3) {
  return Number(value.toFixed(digits));
}

function canonicalConditionId(conditionConcept, conceptById = null) {
  if (!conditionConcept) {
    return null;
  }
  const anchorId = conditionConcept.metric_anchor_id || stemCode(conditionConcept.concept_id) || conditionConcept.concept_id;
  const anchorConcept = conceptById instanceof Map ? conceptById.get(anchorId) : null;
  if (anchorConcept && anchorConcept.level === 2 && conceptDepthInKind(anchorConcept) === 1) {
    return anchorConcept.concept_id;
  }
  return conditionConcept.concept_id;
}

function canonicalConditionSetKey(conditionIds) {
  const uniqueIds = Array.from(new Set((conditionIds || []).filter(Boolean).map(String)));
  uniqueIds.sort((a, b) => a.localeCompare(b));
  return uniqueIds.join('+');
}

function conditionSetContainsAll(conditionIds, requiredIds) {
  const conditionSet = new Set(conditionIds || []);
  return (requiredIds || []).every((conditionId) => conditionSet.has(conditionId));
}

function metricStrengthScore(metricRow, viewMode = 'Overall') {
  if (!metricRow) {
    return Number.POSITIVE_INFINITY;
  }
  if (viewMode === 'Performance') {
    return Number.isFinite(metricRow.perf) ? metricRow.perf : Number.POSITIVE_INFINITY;
  }
  if (viewMode === 'Evidence') {
    return GRADE_ORDER[metricRow.evidence_grade] ?? Number.POSITIVE_INFINITY;
  }
  if (viewMode === 'Intended use') {
    if (metricRow.intended_use_level === INTENDED_USE_IN) {
      return 3;
    }
    if (metricRow.intended_use_level === INTENDED_USE_PARTIAL) {
      return 2;
    }
    return 1;
  }
  const overall = overallGradeFromRow(metricRow);
  if (!overall || !Number.isFinite(overall.score)) {
    return Number.POSITIVE_INFINITY;
  }
  return overall.score;
}

function weakestMetricRow(rows, viewMode = 'Overall') {
  const availableRows = (rows || []).filter(Boolean);
  if (!availableRows.length) {
    return null;
  }
  return availableRows.reduce((weakest, row) => {
    const rowScore = metricStrengthScore(row, viewMode);
    const weakestScore = metricStrengthScore(weakest, viewMode);
    if (rowScore < weakestScore) {
      return row;
    }
    return weakest;
  }, availableRows[0]);
}

function weightedMean(values, weights) {
  if (!values.length) {
    return 0;
  }

  let weightedTotal = 0;
  let weightTotal = 0;
  for (let i = 0; i < values.length; i += 1) {
    const weight = weights[i] ?? 0;
    weightedTotal += values[i] * weight;
    weightTotal += weight;
  }

  return weightTotal > 0 ? weightedTotal / weightTotal : 0;
}

function percentile(values, p) {
  if (values.length === 0) {
    return 0;
  }

  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * clamp(p, 0, 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);

  if (lower === upper) {
    return sorted[lower];
  }

  const blend = position - lower;
  return sorted[lower] * (1 - blend) + sorted[upper] * blend;
}

function conceptDepthInKind(concept) {
  const depth = Number(concept?.depth_in_kind);
  return Number.isFinite(depth) && depth > 0 ? depth : 1;
}

function stemCode(code) {
  if (!code || !String(code).includes('.')) {
    return code || null;
  }
  return String(code).replace(/\.[^.]+$/, '');
}

function lensLabelFromCombo(combo) {
  return `${combo.age_lens} | ${combo.sex_lens} | ${combo.ethnicity_lens}`;
}

function intendedUseLevelFromCoverage(coverage) {
  const bounded = clamp(coverage, 0, 1);
  if (bounded <= 0) {
    return INTENDED_USE_OUT;
  }
  if (bounded >= 0.9999) {
    return INTENDED_USE_IN;
  }
  return INTENDED_USE_PARTIAL;
}

function parseNullableNumber(value) {
  return Number.isFinite(value) ? Number(value) : null;
}

function parseNullableInteger(value) {
  if (!Number.isFinite(value)) {
    return null;
  }
  return Math.round(Number(value));
}

function deriveEvidenceFields({
  validation_type,
  n_studies,
  n_sites,
  peer_reviewed_studies,
  n_samples,
  prevalence_score,
  task_mode,
  chapter_no,
  rareIsland,
  fallback_evidence_grade,
  hasValidationData
}) {
  if (!hasValidationData) {
    return {
      evidence_grade: null,
      validation_type: null,
      n_studies: null,
      peer_reviewed_studies: null
    };
  }

  const normalizedValidationType =
    normalizeValidationType(validation_type) ||
    inferValidationTypeFromEvidenceGrade(fallback_evidence_grade) ||
    'internal_test';
  const normalizedSamples = Number.isFinite(n_samples) ? Math.max(24, Math.round(n_samples)) : null;
  const normalizedSites = Number.isFinite(n_sites) ? Math.max(1, Math.round(n_sites)) : null;
  const normalizedStudies =
    Number.isFinite(n_studies) && n_studies > 0
      ? Math.round(n_studies)
      : estimateStudyCountFromSampleSize(normalizedSamples, normalizedValidationType);

  const normalizedPeerReviewed =
    Number.isFinite(peer_reviewed_studies) && peer_reviewed_studies >= 0
      ? clamp(Math.round(peer_reviewed_studies), 0, normalizedStudies || 0)
      : estimatePeerReviewedStudyCount({
          n_studies: normalizedStudies,
          validation_type: normalizedValidationType
        });

  if (!normalizedSamples || !normalizedStudies) {
    return {
      evidence_grade: fallback_evidence_grade || null,
      validation_type: normalizedValidationType,
      n_studies: normalizedStudies,
      peer_reviewed_studies: normalizedPeerReviewed
    };
  }

  return {
    evidence_grade: deriveEvidenceGrade({
      validation_type: normalizedValidationType,
      n_studies: normalizedStudies,
      n_sites: normalizedSites,
      peer_reviewed_studies: normalizedPeerReviewed,
      n_samples: normalizedSamples,
      prevalence_score,
      task_mode,
      chapter_no,
      rareIsland
    }),
    validation_type: normalizedValidationType,
    n_studies: normalizedStudies,
    peer_reviewed_studies: normalizedPeerReviewed
  };
}

function normalizeIntendedUseLevel(level, inIntendedUse, coverage) {
  const normalized = String(level || '').trim().toLowerCase();
  if (normalized === INTENDED_USE_OUT || normalized === 'not_covered') {
    return INTENDED_USE_OUT;
  }
  if (
    normalized === INTENDED_USE_PARTIAL ||
    normalized === 'partial' ||
    normalized === 'low' ||
    normalized === 'middle' ||
    normalized === 'large'
  ) {
    return INTENDED_USE_PARTIAL;
  }
  if (normalized === INTENDED_USE_IN || normalized === 'full' || normalized === 'in_scope') {
    return INTENDED_USE_IN;
  }
  if (Number.isFinite(coverage)) {
    return intendedUseLevelFromCoverage(coverage);
  }
  return inIntendedUse ? INTENDED_USE_IN : INTENDED_USE_OUT;
}

function nearestByScore(score, optionsByScore) {
  if (!Number.isFinite(score)) {
    return null;
  }

  let selected = null;
  let minDelta = Number.POSITIVE_INFINITY;
  Object.entries(optionsByScore).forEach(([option, optionScore]) => {
    if (!Number.isFinite(optionScore)) {
      return;
    }
    const delta = Math.abs(optionScore - score);
    if (delta < minDelta) {
      minDelta = delta;
      selected = option;
    }
  });
  return selected;
}

function axisSpecificValues(options, allValue) {
  const axis = Array.isArray(options) ? options.filter(Boolean) : [];
  const specific = axis.filter((value) => value !== allValue);
  return specific.length > 0 ? specific : axis;
}

function expandComboOptions(combo, metricAxes) {
  const ages =
    combo.age_lens === AGE_ALL_VALUE
      ? axisSpecificValues(metricAxes.age_lens, AGE_ALL_VALUE)
      : [combo.age_lens];
  const sexes =
    combo.sex_lens === SEX_ALL_VALUE
      ? axisSpecificValues(metricAxes.sex_lens, SEX_ALL_VALUE)
      : [combo.sex_lens];
  const ethnicities =
    combo.ethnicity_lens === ETHNICITY_ALL_VALUE
      ? axisSpecificValues(metricAxes.ethnicity_lens, ETHNICITY_ALL_VALUE)
      : [combo.ethnicity_lens];

  const expanded = [];
  ages.forEach((age_lens) => {
    sexes.forEach((sex_lens) => {
      ethnicities.forEach((ethnicity_lens) => {
        expanded.push({
          ...combo,
          age_lens,
          sex_lens,
          ethnicity_lens
        });
      });
    });
  });
  return expanded;
}

function aggregateWarnings(childRows, inIntendedUse, taskMode) {
  const counts = new Map();

  childRows.forEach((row) => {
    row.warnings.forEach((warning) => {
      counts.set(warning, (counts.get(warning) || 0) + 1);
    });
  });

  const threshold = Math.max(1, Math.ceil(childRows.length * 0.3));
  const warnings = [];

  counts.forEach((count, warning) => {
    if (count >= threshold) {
      warnings.push(warning);
    }
  });

  if (!inIntendedUse && !warnings.includes('out_of_scope_group')) {
    warnings.push('out_of_scope_group');
  }
  if (taskMode === 'Clinician Facing CDSS' || taskMode === 'CDSS') {
    warnings.push('conservative_rollup_p20');
  }

  return Array.from(new Set(warnings)).sort();
}

function generateRollupMetricRow({ concept, combo, childRows, childWeights }) {
  const prevalenceValues =
    Array.isArray(childWeights) && childWeights.length === childRows.length
      ? childWeights.map((weight) => (Number.isFinite(weight) ? Number(weight) : 0))
      : childRows.map(() => 1);
  const weights = prevalenceValues.map((value) => (value > 0 ? value : 1));
  const inScopeCount = childRows.filter((row) => row.intended_use_level === INTENDED_USE_IN).length;
  const partialCount = childRows.filter((row) => row.intended_use_level === INTENDED_USE_PARTIAL).length;
  const intendedUseCoverage = round(clamp((inScopeCount + 0.5 * partialCount) / Math.max(1, childRows.length), 0, 1), 4);
  const intendedUseLevel = intendedUseLevelFromCoverage(intendedUseCoverage);
  const inIntendedUse = intendedUseLevel !== INTENDED_USE_OUT;

  const childPerf = [];
  const perfWeights = [];
  const childHalfWidths = [];
  const ciWeights = [];
  const sampleCounts = [];
  const siteCounts = [];
  const studyCounts = [];
  const peerReviewedCounts = [];
  const validationTypeScores = [];
  const sampleWeights = [];

  for (let i = 0; i < childRows.length; i += 1) {
    const row = childRows[i];
    const weight = weights[i] ?? 1;

    if (Number.isFinite(row.perf)) {
      childPerf.push(row.perf);
      perfWeights.push(weight);
    }

    if (Number.isFinite(row.ci_low) && Number.isFinite(row.ci_high)) {
      childHalfWidths.push((row.ci_high - row.ci_low) / 2);
      ciWeights.push(weight);
    }

    if (Number.isFinite(row.n_samples) && Number.isFinite(row.n_sites)) {
      sampleCounts.push(row.n_samples);
      siteCounts.push(row.n_sites);
      sampleWeights.push(weight);
    }

    if (Number.isFinite(row.n_studies)) {
      studyCounts.push(row.n_studies);
    } else if (Number.isFinite(row.n_samples)) {
      const inferredStudies = estimateStudyCountFromSampleSize(row.n_samples, row.validation_type || 'benchmark');
      if (Number.isFinite(inferredStudies)) {
        studyCounts.push(inferredStudies);
      }
    }

    if (Number.isFinite(row.peer_reviewed_studies)) {
      peerReviewedCounts.push(row.peer_reviewed_studies);
    }

    const validationType = normalizeValidationType(row.validation_type);
    const validationTypeScore = VALIDATION_TYPE_SCORES[validationType];
    if (Number.isFinite(validationTypeScore)) {
      validationTypeScores.push(validationTypeScore);
    }
  }

  const perf =
    childPerf.length === 0
      ? null
      : combo.task_mode === 'Clinician Facing CDSS' || combo.task_mode === 'CDSS'
        ? round(percentile(childPerf, 0.2))
        : round(weightedMean(childPerf, perfWeights));

  const weightedPrevalence = weightedMean(prevalenceValues, weights);

  let ci_low = null;
  let ci_high = null;
  if (Number.isFinite(perf) && childHalfWidths.length > 0) {
    let halfWidth = weightedMean(childHalfWidths, ciWeights);
    if (combo.task_mode === 'Clinician Facing CDSS' || combo.task_mode === 'CDSS') {
      halfWidth += 0.006;
    }
    ci_low = round(clamp(perf - halfWidth, 0, perf));
    ci_high = round(clamp(perf + halfWidth, perf, 1));
  }

  const n_samples =
    sampleCounts.length > 0
      ? Math.max(
          24,
          Math.round(weightedMean(sampleCounts, sampleWeights))
        )
      : null;
  const n_sites =
    siteCounts.length > 0
      ? Math.max(
          1,
          Math.round(weightedMean(siteCounts, sampleWeights))
        )
      : null;

  const validation_type = nearestByScore(
    validationTypeScores.length > 0 ? weightedMean(validationTypeScores, validationTypeScores.map(() => 1)) : null,
    VALIDATION_TYPE_SCORES
  );
  const n_studies =
    studyCounts.length > 0
      ? Math.max(1, Math.round(weightedMean(studyCounts, studyCounts.map(() => 1))))
      : estimateStudyCountFromSampleSize(n_samples, validation_type || 'benchmark');
  const peer_reviewed_studies =
    peerReviewedCounts.length > 0
      ? clamp(Math.round(weightedMean(peerReviewedCounts, peerReviewedCounts.map(() => 1))), 0, n_studies || 0)
      : estimatePeerReviewedStudyCount({
          n_studies,
          validation_type: validation_type || 'benchmark'
        });

  const hasValidationData =
    Number.isFinite(perf) &&
    Number.isFinite(n_samples) &&
    Number.isFinite(n_sites) &&
    Boolean(validation_type);

  const evidenceFields = deriveEvidenceFields({
    validation_type,
    n_studies,
    n_sites,
    peer_reviewed_studies,
    n_samples,
    prevalence_score: weightedPrevalence,
    task_mode: combo.task_mode,
    chapter_no: concept.chapter_no,
    rareIsland: false,
    fallback_evidence_grade: null,
    hasValidationData
  });

  return {
    concept_id: concept.concept_id,
    task_mode: combo.task_mode,
    context: combo.context,
    lens: lensLabelFromCombo(combo),
    model_version: combo.model_version,
    in_intended_use: inIntendedUse,
    intended_use_coverage: intendedUseCoverage,
    intended_use_level: intendedUseLevel,
    validation_type: evidenceFields.validation_type,
    perf,
    ci_low,
    ci_high,
    evidence_grade: evidenceFields.evidence_grade,
    n_samples,
    n_sites,
    n_studies: evidenceFields.n_studies,
    peer_reviewed_studies: evidenceFields.peer_reviewed_studies,
    warnings: aggregateWarnings(childRows, inIntendedUse, combo.task_mode)
  };
}

function makeComboKeyWithoutModel(combo) {
  return `${combo.context}|${combo.age_lens}|${combo.sex_lens}|${combo.ethnicity_lens}`;
}

function makeMetricKey(conceptId, combo) {
  return `${conceptId}|${combo.task_mode}|${combo.context}|${lensLabelFromCombo(combo)}|${combo.model_version}`;
}

function pushToMapArray(map, key, value) {
  if (!key) {
    return;
  }
  const current = map.get(key);
  if (current) {
    current.push(value);
    return;
  }
  map.set(key, [value]);
}

async function fetchJson(path, { signal } = {}) {
  const resolvedPath = resolvePublicPath(path);
  const response = await fetch(resolvedPath, { signal });
  if (!response.ok) {
    throw new Error(`Failed to load ${resolvedPath} (${response.status})`);
  }
  return response.json();
}

function cacheModelMetrics(path, payload) {
  modelMetricsCache.delete(path);
  modelMetricsCache.set(path, payload);

  while (modelMetricsCache.size > MODEL_METRICS_CACHE_LIMIT) {
    const oldestPath = modelMetricsCache.keys().next().value;
    modelMetricsCache.delete(oldestPath);
  }
}

function validateModelMetricsTable(payload, path) {
  if (!payload || typeof payload !== 'object') {
    throw new Error(`Invalid model metrics payload: ${path}`);
  }
  if (payload.schema_version !== 1) {
    throw new Error(`Unsupported model metrics schema in ${path}. Expected schema_version 1.`);
  }
  if (!Array.isArray(payload.combo_definitions) || !payload.rows_by_condition_id) {
    throw new Error(`Incomplete model metrics payload: ${path}`);
  }

  const rowFormat = new Set(Array.isArray(payload.row_format) ? payload.row_format : []);
  const missingFields = REQUIRED_METRIC_FIELDS.filter((field) => !rowFormat.has(field));
  if (missingFields.length > 0) {
    throw new Error(`Model metrics payload ${path} is missing row fields: ${missingFields.join(', ')}`);
  }

  return payload;
}

function validateMultimorbidityMetricsTable(payload, path) {
  if (!payload || typeof payload !== 'object') {
    throw new Error(`Invalid multimorbidity metrics payload: ${path}`);
  }
  if (payload.schema_version !== 1) {
    throw new Error(`Unsupported multimorbidity metrics schema in ${path}. Expected schema_version 1.`);
  }
  if (!Array.isArray(payload.combo_definitions) || !Array.isArray(payload.combinations)) {
    throw new Error(`Incomplete multimorbidity metrics payload: ${path}`);
  }

  const rowFormat = new Set(Array.isArray(payload.row_format) ? payload.row_format : []);
  const missingFields = REQUIRED_METRIC_FIELDS.filter((field) => !rowFormat.has(field));
  if (missingFields.length > 0) {
    throw new Error(`Multimorbidity metrics payload ${path} is missing row fields: ${missingFields.join(', ')}`);
  }

  return payload;
}

function normalizeComboInput(comboInput, metricAxes, activeModelVersion) {
  const input = comboInput || {};

  const pick = (value, options, fallback) => {
    if (Array.isArray(options) && options.includes(value)) {
      return value;
    }
    if (Array.isArray(options) && options.length > 0) {
      return options[0];
    }
    return fallback;
  };

  return {
    task_mode: pick(input.task_mode, metricAxes.task_mode, 'Clinician Facing CDSS'),
    context: pick(input.context, metricAxes.context, DEFAULT_CONTEXT),
    age_lens: pick(input.age_lens, metricAxes.age_lens, AGE_ALL_VALUE),
    sex_lens: pick(input.sex_lens, metricAxes.sex_lens, SEX_ALL_VALUE),
    ethnicity_lens: pick(input.ethnicity_lens, metricAxes.ethnicity_lens, ETHNICITY_ALL_VALUE),
    model_version: activeModelVersion
  };
}

function aggregateConditionRows(rows, conditionConcept, combo) {
  if (!rows.length) {
    return null;
  }
  if (rows.length === 1) {
    return {
      ...rows[0],
      task_mode: combo.task_mode,
      context: combo.context,
      lens: lensLabelFromCombo(combo),
      model_version: combo.model_version
    };
  }

  let inCount = 0;
  let outCount = 0;
  let perfSum = 0;
  let perfCount = 0;
  let ciLowSum = 0;
  let ciLowCount = 0;
  let ciHighSum = 0;
  let ciHighCount = 0;
  let sampleSum = 0;
  let sampleCount = 0;
  let siteSum = 0;
  let siteCount = 0;
  let studySum = 0;
  let studyCount = 0;
  let peerReviewedSum = 0;
  let peerReviewedCount = 0;
  let validationTypeScoreSum = 0;
  let validationTypeScoreCount = 0;
  const prevalenceScore = Number.isFinite(conditionConcept?.prevalence_score)
    ? conditionConcept.prevalence_score
    : null;
  const warnings = new Set();
  rows.forEach((row) => {
    if (row.intended_use_level === INTENDED_USE_IN) {
      inCount += 1;
    } else if (row.intended_use_level === INTENDED_USE_OUT) {
      outCount += 1;
    }

    if (Number.isFinite(row.perf)) {
      perfSum += row.perf;
      perfCount += 1;
    }
    if (Number.isFinite(row.ci_low)) {
      ciLowSum += row.ci_low;
      ciLowCount += 1;
    }
    if (Number.isFinite(row.ci_high)) {
      ciHighSum += row.ci_high;
      ciHighCount += 1;
    }
    if (Number.isFinite(row.n_samples)) {
      sampleSum += row.n_samples;
      sampleCount += 1;
    }
    if (Number.isFinite(row.n_sites)) {
      siteSum += row.n_sites;
      siteCount += 1;
    }

    if (Number.isFinite(row.n_studies)) {
      studySum += row.n_studies;
      studyCount += 1;
    }

    if (Number.isFinite(row.peer_reviewed_studies)) {
      peerReviewedSum += row.peer_reviewed_studies;
      peerReviewedCount += 1;
    }

    const validationType = normalizeValidationType(row.validation_type);
    const validationTypeScore = VALIDATION_TYPE_SCORES[validationType];
    if (Number.isFinite(validationTypeScore)) {
      validationTypeScoreSum += validationTypeScore;
      validationTypeScoreCount += 1;
    }

    (row.warnings || []).forEach((warning) => warnings.add(warning));
  });

  const intendedUseLevel =
    inCount === rows.length
      ? INTENDED_USE_IN
      : outCount === rows.length
        ? INTENDED_USE_OUT
        : INTENDED_USE_PARTIAL;
  const intendedUseCoverage = (inCount + 0.5 * (rows.length - inCount - outCount)) / rows.length;

  if (intendedUseLevel !== INTENDED_USE_IN) {
    warnings.add('out_of_scope_group');
  } else {
    warnings.delete('out_of_scope_group');
  }

  const perf = perfCount > 0 ? round(perfSum / perfCount) : null;
  const n_samples = sampleCount > 0 ? Math.max(24, Math.round(sampleSum / sampleCount)) : null;
  const n_sites = siteCount > 0 ? Math.max(1, Math.round(siteSum / siteCount)) : null;
  const validation_type = nearestByScore(
    validationTypeScoreCount > 0 ? validationTypeScoreSum / validationTypeScoreCount : null,
    VALIDATION_TYPE_SCORES
  );
  const n_studies =
    studyCount > 0
      ? Math.max(1, Math.round(studySum / studyCount))
      : estimateStudyCountFromSampleSize(n_samples, validation_type || 'benchmark');
  const peer_reviewed_studies =
    peerReviewedCount > 0
      ? clamp(Math.round(peerReviewedSum / peerReviewedCount), 0, n_studies || 0)
      : estimatePeerReviewedStudyCount({
          n_studies,
          validation_type: validation_type || 'benchmark'
        });
  const hasValidationData = Number.isFinite(perf) && Boolean(validation_type);
  const evidenceFields = deriveEvidenceFields({
    validation_type,
    n_studies,
    n_sites,
    peer_reviewed_studies,
    n_samples,
    prevalence_score: prevalenceScore,
    task_mode: combo.task_mode,
    chapter_no: conditionConcept?.chapter_no,
    rareIsland: false,
    fallback_evidence_grade: null,
    hasValidationData
  });

  return {
    concept_id: conditionConcept.concept_id,
    task_mode: combo.task_mode,
    context: combo.context,
    lens: lensLabelFromCombo(combo),
    model_version: combo.model_version,
    perf,
    ci_low: ciLowCount > 0 ? round(ciLowSum / ciLowCount) : null,
    ci_high: ciHighCount > 0 ? round(ciHighSum / ciHighCount) : null,
    evidence_grade: evidenceFields.evidence_grade,
    n_samples,
    n_sites,
    n_studies: evidenceFields.n_studies,
    peer_reviewed_studies: evidenceFields.peer_reviewed_studies,
    in_intended_use: intendedUseLevel !== INTENDED_USE_OUT,
    intended_use_coverage: round(clamp(intendedUseCoverage, 0, 1), 4),
    intended_use_level: intendedUseLevel,
    validation_type: evidenceFields.validation_type,
    warnings: Array.from(warnings).sort()
  };
}

function tupleValue(tuple, rowFormatIndex, key) {
  const explicitIndex = rowFormatIndex.get(key);
  if (Number.isInteger(explicitIndex) && explicitIndex >= 0 && explicitIndex < tuple.length) {
    return tuple[explicitIndex];
  }
  return undefined;
}

function decodeConditionTuple(tuple, concept, combo, rowFormatIndex) {
  if (!Array.isArray(tuple)) {
    return null;
  }

  const perf = parseNullableNumber(tupleValue(tuple, rowFormatIndex, 'perf'));
  const ci_low = parseNullableNumber(tupleValue(tuple, rowFormatIndex, 'ci_low'));
  const ci_high = parseNullableNumber(tupleValue(tuple, rowFormatIndex, 'ci_high'));
  const rawEvidenceGrade = String(tupleValue(tuple, rowFormatIndex, 'evidence_grade') || '').trim() || null;
  const n_samplesRaw = parseNullableInteger(tupleValue(tuple, rowFormatIndex, 'n_samples'));
  const n_sitesRaw = parseNullableInteger(tupleValue(tuple, rowFormatIndex, 'n_sites'));
  const n_studiesRaw = parseNullableInteger(tupleValue(tuple, rowFormatIndex, 'n_studies'));
  const peerReviewedRaw = parseNullableInteger(tupleValue(tuple, rowFormatIndex, 'peer_reviewed_studies'));
  const inIntendedUseFlag = tupleValue(tuple, rowFormatIndex, 'in_intended_use');
  const inIntendedUse = inIntendedUseFlag === 1 || inIntendedUseFlag === '1' || inIntendedUseFlag === true;
  const intendedUseCoverage = parseNullableNumber(tupleValue(tuple, rowFormatIndex, 'intended_use_coverage'));
  const intendedUseLevel = normalizeIntendedUseLevel(
    tupleValue(tuple, rowFormatIndex, 'intended_use_level'),
    inIntendedUse,
    intendedUseCoverage
  );
  const validationTypeRaw = tupleValue(tuple, rowFormatIndex, 'validation_type') ?? null;
  const warningsRaw = tupleValue(tuple, rowFormatIndex, 'warnings');
  const warnings = Array.isArray(warningsRaw) ? warningsRaw : [];
  const hasValidationData = Boolean(validationTypeRaw) && !warnings.includes('no_validation_data');
  const n_samples = Number.isFinite(n_samplesRaw) ? Math.max(24, n_samplesRaw) : null;
  const n_sites = Number.isFinite(n_sitesRaw) ? Math.max(1, n_sitesRaw) : null;
  const evidenceFields = deriveEvidenceFields({
    validation_type: validationTypeRaw,
    n_studies: n_studiesRaw,
    n_sites,
    peer_reviewed_studies: peerReviewedRaw,
    n_samples,
    prevalence_score: Number.isFinite(concept?.prevalence_score) ? concept.prevalence_score : null,
    task_mode: combo.task_mode,
    chapter_no: concept?.chapter_no,
    rareIsland: false,
    fallback_evidence_grade: rawEvidenceGrade,
    hasValidationData
  });

  return {
    concept_id: concept.concept_id,
    task_mode: combo.task_mode,
    context: combo.context,
    lens: lensLabelFromCombo(combo),
    model_version: combo.model_version,
    perf,
    ci_low,
    ci_high,
    evidence_grade: evidenceFields.evidence_grade,
    n_samples,
    n_sites,
    n_studies: evidenceFields.n_studies,
    peer_reviewed_studies: evidenceFields.peer_reviewed_studies,
    in_intended_use: inIntendedUse,
    intended_use_coverage: Number.isFinite(intendedUseCoverage)
      ? intendedUseCoverage
      : inIntendedUse
        ? 1
        : 0,
    intended_use_level: intendedUseLevel,
    validation_type: evidenceFields.validation_type,
    warnings
  };
}

function summarizeDataset({ topLevelConditions, getMetricRow, combo }) {
  const totals = {
    perf: 0,
    certainty: 0,
    evidence: 0,
    overall: 0
  };
  let count = 0;

  topLevelConditions.forEach((condition) => {
    const row = getMetricRow(condition.concept_id, combo);
    if (!row || !Number.isFinite(row.perf)) {
      return;
    }
    const ciWidth =
      Number.isFinite(row.ci_low) && Number.isFinite(row.ci_high)
        ? clamp(row.ci_high - row.ci_low, 0, 1)
        : 0;
    const certainty = clamp(1 - ciWidth, 0, 1);
    const evidence = EVIDENCE_GRADE_SCORES[row.evidence_grade] ?? 0.25;
    const intendedUse =
      row.intended_use_level === INTENDED_USE_IN
        ? 1
        : row.intended_use_level === INTENDED_USE_PARTIAL
          ? 0.5
          : 0;
    const overall = clamp(0.5 * row.perf + 0.35 * evidence + 0.15 * intendedUse, 0, 1);

    totals.perf += row.perf;
    totals.certainty += certainty;
    totals.evidence += evidence;
    totals.overall += overall;
    count += 1;
  });

  const divisor = Math.max(1, count);
  return {
    conditionCount: topLevelConditions.length,
    averagePerf: round(totals.perf / divisor, 3),
    averageCertainty: round(totals.certainty / divisor, 3),
    averageEvidence: round(totals.evidence / divisor, 3),
    averageOverall: round(totals.overall / divisor, 3)
  };
}

export function createEmptyDataset() {
  return {
    meta: {},
    concepts: [],
    tiles: [],
    metricAxes: {
      task_mode: [],
      context: [DEFAULT_CONTEXT],
      age_lens: [],
      sex_lens: [],
      ethnicity_lens: [],
      model_version: []
    },
    getMetricRow: () => null,
    getCanonicalConditionId: () => null,
    getMultimorbidityRow: () => null,
    getMultimorbidityDisplayRow: () => null,
    getMultimorbidityCandidateIds: () => [],
    hasMultimorbidityData: false,
    metricsByKey: {},
    metrics: {}
  };
}

export async function loadTableConfig() {
  if (!tableConfigPromise) {
    tableConfigPromise = Promise.all([
      fetchJson(ATLAS_BASE_PATH),
      fetchJson(PREVALENCE_PATH),
      fetchJson(MODEL_REGISTRY_PATH)
    ]).then(([baseData, prevalenceData, modelRegistry]) => ({
      baseData,
      prevalenceData,
      modelRegistry
    })).catch((error) => {
      tableConfigPromise = null;
      throw error;
    });
  }
  return tableConfigPromise;
}

export async function loadModelMetricsTable(metricsPath, { signal } = {}) {
  if (!metricsPath || typeof metricsPath !== 'string') {
    throw new Error('metricsPath is required.');
  }

  const resolvedMetricsPath = resolvePublicPath(metricsPath);
  if (modelMetricsCache.has(resolvedMetricsPath)) {
    const cached = modelMetricsCache.get(resolvedMetricsPath);
    cacheModelMetrics(resolvedMetricsPath, cached);
    return cached;
  }

  const payload = validateModelMetricsTable(
    await fetchJson(resolvedMetricsPath, { signal }),
    resolvedMetricsPath
  );
  if (!signal?.aborted) {
    cacheModelMetrics(resolvedMetricsPath, payload);
  }
  return payload;
}

export async function loadMultimorbidityMetricsTable(metricsPath, { signal } = {}) {
  if (!metricsPath || typeof metricsPath !== 'string') {
    return null;
  }

  const resolvedMetricsPath = resolvePublicPath(metricsPath);
  if (modelMetricsCache.has(resolvedMetricsPath)) {
    const cached = modelMetricsCache.get(resolvedMetricsPath);
    cacheModelMetrics(resolvedMetricsPath, cached);
    return cached;
  }

  const payload = validateMultimorbidityMetricsTable(
    await fetchJson(resolvedMetricsPath, { signal }),
    resolvedMetricsPath
  );
  if (!signal?.aborted) {
    cacheModelMetrics(resolvedMetricsPath, payload);
  }
  return payload;
}

export function buildTableDataset({
  baseData,
  prevalenceData,
  modelRegistry,
  modelMetricsData,
  multimorbidityMetricsData = null,
  activeModelVersion,
  activeUseCase,
  activeModelEntry: activeModelEntryInput
}) {
  if (!baseData || !modelRegistry || !modelMetricsData || !prevalenceData) {
    return createEmptyDataset();
  }

  const prevalenceByCode = prevalenceData?.scores_by_code || {};
  const prevalenceMin = Number.isFinite(Number(prevalenceData?.min_score)) ? Number(prevalenceData.min_score) : 0.01;
  const prevalenceMax = Number.isFinite(Number(prevalenceData?.max_score)) ? Number(prevalenceData.max_score) : 0.99;
  const concepts = (baseData.concepts || []).map((concept) => {
    if (concept?.level !== 2) {
      return concept;
    }
    const prevalence = normalizePrevalenceValue(prevalenceByCode[concept.concept_id], {
      min: prevalenceMin,
      max: prevalenceMax,
      fallback: null
    });
    if (!Number.isFinite(prevalence)) {
      return concept;
    }
    return {
      ...concept,
      prevalence_score: prevalence
    };
  });

  const conceptById = new Map(concepts.map((concept) => [concept.concept_id, concept]));
  const modelVersion = activeModelVersion || modelMetricsData.model_version || modelRegistry.default_model_version;
  const activeModelEntry =
    activeModelEntryInput ||
    (modelRegistry.models || []).find((model) => model.model_version === modelVersion) ||
    null;

  const configuredUseCase =
    String(activeUseCase || activeModelEntry?.use_case || modelMetricsData.use_case || '').trim() || null;

  const comboDefinitionsFromModel = Array.isArray(modelMetricsData.combo_definitions)
    ? modelMetricsData.combo_definitions
    : [];
  const comboDefinitionsFromBase = Array.isArray(baseData.combo_definitions) ? baseData.combo_definitions : [];
  const baseFilteredByUseCase =
    configuredUseCase == null
      ? comboDefinitionsFromBase
      : comboDefinitionsFromBase.filter((combo) => combo.task_mode === configuredUseCase);

  const comboDefinitionsRaw =
    comboDefinitionsFromModel.length > 0
      ? comboDefinitionsFromModel
      : baseFilteredByUseCase;

  const comboDefinitions = comboDefinitionsRaw.map((combo) => ({
    ...combo,
    task_mode: configuredUseCase || combo.task_mode || modelMetricsData.use_case || 'Unknown use case'
  }));

  const uniqueValues = (values, fallback = []) => {
    const items = Array.from(new Set(values.filter(Boolean)));
    return items.length > 0 ? items : fallback;
  };

  const metricAxes = {
    task_mode: configuredUseCase
      ? [configuredUseCase]
      : modelMetricsData.metric_axes?.task_mode && modelMetricsData.metric_axes.task_mode.length > 0
        ? modelMetricsData.metric_axes.task_mode
        : uniqueValues(comboDefinitions.map((combo) => combo.task_mode)),
    context:
      (modelMetricsData.metric_axes?.context && modelMetricsData.metric_axes.context.length > 0
        ? modelMetricsData.metric_axes.context
        : uniqueValues(comboDefinitions.map((combo) => combo.context)).length > 0
          ? uniqueValues(comboDefinitions.map((combo) => combo.context))
          : baseData.metric_axes?.context || [DEFAULT_CONTEXT]),
    age_lens:
      modelMetricsData.metric_axes?.age_lens && modelMetricsData.metric_axes.age_lens.length > 0
        ? modelMetricsData.metric_axes.age_lens
        : baseData.metric_axes?.age_lens || [],
    sex_lens:
      modelMetricsData.metric_axes?.sex_lens && modelMetricsData.metric_axes.sex_lens.length > 0
        ? modelMetricsData.metric_axes.sex_lens
        : baseData.metric_axes?.sex_lens || [],
    ethnicity_lens:
      modelMetricsData.metric_axes?.ethnicity_lens && modelMetricsData.metric_axes.ethnicity_lens.length > 0
        ? modelMetricsData.metric_axes.ethnicity_lens
        : baseData.metric_axes?.ethnicity_lens || [],
    model_version: (modelRegistry.models || []).map((model) => model.model_version)
  };
  const rowFormatIndex = new Map(
    (Array.isArray(modelMetricsData.row_format) ? modelMetricsData.row_format : []).map((entry, index) => [
      String(entry || ''),
      index
    ])
  );
  const comboIndexByKey = new Map();
  comboDefinitions.forEach((combo, index) => {
    comboIndexByKey.set(makeComboKeyWithoutModel(combo), index);
  });
  const expandedCombosByKey = new Map();
  const metricCache = new Map();
  const MISSING_METRIC = Symbol('missing-metric');

  const topLevelConditionIds = new Set(baseData.top_level_condition_ids || []);
  const conditionConceptIdsByBlockId = new Map();
  const conditionConceptIdsByChapterId = new Map();
  const chapterConceptIds = [];
  const blockConceptIdsByChapterId = new Map();

  concepts.forEach((concept) => {
    if (concept.level === 0) {
      chapterConceptIds.push(concept.concept_id);
      return;
    }
    if (concept.level === 1) {
      pushToMapArray(blockConceptIdsByChapterId, concept.parent_id, concept.concept_id);
      return;
    }
    if (concept.level !== 2 || conceptDepthInKind(concept) !== 1 || !topLevelConditionIds.has(concept.concept_id)) {
      return;
    }
    pushToMapArray(conditionConceptIdsByBlockId, concept.parent_id, concept.concept_id);
    const blockConcept = conceptById.get(concept.parent_id);
    pushToMapArray(conditionConceptIdsByChapterId, blockConcept?.parent_id, concept.concept_id);
  });

  function expandedCombosFor(combo) {
    const key = makeComboKeyWithoutModel(combo);
    if (expandedCombosByKey.has(key)) {
      return expandedCombosByKey.get(key);
    }
    const expanded = expandComboOptions(combo, metricAxes)
      .map((expandedCombo) => {
        const comboIndex = comboIndexByKey.get(makeComboKeyWithoutModel(expandedCombo));
        if (!Number.isInteger(comboIndex)) {
          return null;
        }
        return {
          combo: expandedCombo,
          comboIndex
        };
      })
      .filter(Boolean);
    expandedCombosByKey.set(key, expanded);
    return expanded;
  }

  function decodeRowAtIndex(conditionConcept, combo, rows, comboIndex) {
    if (!Number.isInteger(comboIndex) || comboIndex < 0 || comboIndex >= rows.length) {
      return null;
    }
    return decodeConditionTuple(rows[comboIndex], conditionConcept, combo, rowFormatIndex);
  }

  function getConditionRow(conditionConcept, combo) {
    const rows = modelMetricsData.rows_by_condition_id?.[conditionConcept.concept_id];
    if (!Array.isArray(rows)) {
      return null;
    }

    const exactComboIndex = comboIndexByKey.get(makeComboKeyWithoutModel(combo));
    if (Number.isInteger(exactComboIndex)) {
      return decodeRowAtIndex(conditionConcept, combo, rows, exactComboIndex);
    }

    const expanded = expandedCombosFor(combo);
    if (expanded.length === 0) {
      return null;
    }
    const expandedRows = expanded
      .map(({ combo: expandedCombo, comboIndex }) => {
        return decodeRowAtIndex(conditionConcept, expandedCombo, rows, comboIndex);
      })
      .filter(Boolean);

    return aggregateConditionRows(expandedRows, conditionConcept, combo);
  }

  function getHighDepthConditionRow(conditionConcept, combo) {
    const anchorId = conditionConcept.metric_anchor_id || stemCode(conditionConcept.concept_id);
    const anchorConcept = anchorId ? conceptById.get(anchorId) || null : null;
    const isAnchorTopLevel = anchorConcept && anchorConcept.level === 2 && conceptDepthInKind(anchorConcept) === 1;

    if (isAnchorTopLevel) {
      const anchorRow = getMetricRow(anchorConcept.concept_id, combo);
      if (anchorRow) {
        return {
          ...anchorRow,
          concept_id: conditionConcept.concept_id,
          warnings: Array.isArray(anchorRow.warnings) ? [...anchorRow.warnings] : []
        };
      }
    }

    return null;
  }

  function getBlockRow(blockConcept, combo) {
    const childConditionIds = conditionConceptIdsByBlockId.get(blockConcept.concept_id) || [];
    const childConditions = childConditionIds
      .map((id) => conceptById.get(id))
      .filter((concept) => concept && concept.level === 2 && conceptDepthInKind(concept) === 1);
    const childPairs = childConditions
      .map((condition) => ({
        condition,
        row: getMetricRow(condition.concept_id, combo)
      }))
      .filter((pair) => Boolean(pair.row));
    const childRows = childPairs.map((pair) => pair.row);
    const childWeights = childPairs.map((pair) => pair.condition.prevalence_score);

    return generateRollupMetricRow({
      concept: blockConcept,
      combo,
      childRows,
      childWeights
    });
  }

  function getChapterRow(chapterConcept, combo) {
    const childConditionIds = conditionConceptIdsByChapterId.get(chapterConcept.concept_id) || [];
    const childConditions = childConditionIds
      .map((id) => conceptById.get(id))
      .filter((concept) => concept && concept.level === 2 && conceptDepthInKind(concept) === 1);
    const childPairs = childConditions
      .map((condition) => ({
        condition,
        row: getMetricRow(condition.concept_id, combo)
      }))
      .filter((pair) => Boolean(pair.row));
    const childRows = childPairs.map((pair) => pair.row);
    const childWeights = childPairs.map((pair) => pair.condition.prevalence_score);

    return generateRollupMetricRow({
      concept: chapterConcept,
      combo,
      childRows,
      childWeights
    });
  }

  function getMetricRow(conceptId, comboInput) {
    const concept = conceptById.get(conceptId);
    if (!concept) {
      return null;
    }

    const combo = normalizeComboInput(comboInput, metricAxes, modelVersion);
    const key = makeMetricKey(conceptId, combo);
    if (metricCache.has(key)) {
      const cached = metricCache.get(key);
      return cached === MISSING_METRIC ? null : cached;
    }

    let row = null;
    if (concept.level === 2) {
      if (conceptDepthInKind(concept) > 1) {
        row = getHighDepthConditionRow(concept, combo);
      } else {
        row = getConditionRow(concept, combo);
      }
    } else if (concept.level === 1) {
      row = getBlockRow(concept, combo);
    } else if (concept.level === 0) {
      row = getChapterRow(concept, combo);
    }

    metricCache.set(key, row || MISSING_METRIC);
    return row;
  }

  const multimorbidityComboDefinitions = Array.isArray(multimorbidityMetricsData?.combo_definitions)
    ? multimorbidityMetricsData.combo_definitions.map((combo) => ({
        ...combo,
        task_mode: configuredUseCase || combo.task_mode || multimorbidityMetricsData.use_case || 'Unknown use case'
      }))
    : [];
  const multimorbidityRowFormatIndex = new Map(
    (Array.isArray(multimorbidityMetricsData?.row_format) ? multimorbidityMetricsData.row_format : []).map((entry, index) => [
      String(entry || ''),
      index
    ])
  );
  const multimorbidityComboIndexByKey = new Map();
  multimorbidityComboDefinitions.forEach((combo, index) => {
    multimorbidityComboIndexByKey.set(makeComboKeyWithoutModel(combo), index);
  });
  const multimorbidityExpandedCombosByKey = new Map();
  const multimorbidityCombinationByKey = new Map();
  const multimorbidityCache = new Map();

  function canonicalConditionIdsForMultimorbidity(conditionIds) {
    return Array.from(new Set((conditionIds || [])
      .map((conditionId) => {
        const concept = conceptById.get(conditionId);
        if (!concept || concept.level !== 2) {
          return null;
        }
        return canonicalConditionId(concept, conceptById);
      })
      .filter(Boolean)))
      .sort((a, b) => a.localeCompare(b));
  }

  function averagePrevalenceForConditionIds(conditionIds) {
    const values = (conditionIds || [])
      .map((conditionId) => {
        const concept = conceptById.get(conditionId);
        return Number.isFinite(concept?.prevalence_score) ? concept.prevalence_score : null;
      })
      .filter(Number.isFinite);
    return values.length ? weightedMean(values, values.map(() => 1)) : null;
  }

  function combinationLabel(conditionIds, explicitLabel) {
    const label = String(explicitLabel || '').trim();
    if (label) {
      return label;
    }
    return (conditionIds || [])
      .map((conditionId) => conceptById.get(conditionId)?.pt || conditionId)
      .join(' + ');
  }

  if (multimorbidityMetricsData && Array.isArray(multimorbidityMetricsData.combinations)) {
    multimorbidityMetricsData.combinations.forEach((combination) => {
      const conditionIds = canonicalConditionIdsForMultimorbidity(combination?.condition_ids);
      if (conditionIds.length < 2) {
        return;
      }
      const key = canonicalConditionSetKey(conditionIds);
      if (!key || multimorbidityCombinationByKey.has(key)) {
        return;
      }
      multimorbidityCombinationByKey.set(key, {
        key,
        condition_ids: conditionIds,
        label: combinationLabel(conditionIds, combination.label),
        rows: Array.isArray(combination.rows) ? combination.rows : [],
        prevalence_score: averagePrevalenceForConditionIds(conditionIds)
      });
    });
  }

  function expandedMultimorbidityCombosFor(combo) {
    const key = makeComboKeyWithoutModel(combo);
    if (multimorbidityExpandedCombosByKey.has(key)) {
      return multimorbidityExpandedCombosByKey.get(key);
    }
    const expanded = expandComboOptions(combo, metricAxes)
      .map((expandedCombo) => {
        const comboIndex = multimorbidityComboIndexByKey.get(makeComboKeyWithoutModel(expandedCombo));
        if (!Number.isInteger(comboIndex)) {
          return null;
        }
        return {
          combo: expandedCombo,
          comboIndex
        };
      })
      .filter(Boolean);
    multimorbidityExpandedCombosByKey.set(key, expanded);
    return expanded;
  }

  function attachMultimorbidityFields(row, combination) {
    if (!row) {
      return null;
    }
    return {
      ...row,
      concept_id: combination.key,
      condition_ids: [...combination.condition_ids],
      combination_label: combination.label,
      is_multimorbidity: true,
      warnings: Array.isArray(row.warnings) ? [...row.warnings] : []
    };
  }

  function decodeMultimorbidityRowAtIndex(combination, combo, comboIndex) {
    if (!Number.isInteger(comboIndex) || comboIndex < 0 || comboIndex >= combination.rows.length) {
      return null;
    }
    const syntheticConcept = {
      concept_id: combination.key,
      level: 2,
      depth_in_kind: 1,
      pt: combination.label,
      prevalence_score: combination.prevalence_score
    };
    return attachMultimorbidityFields(
      decodeConditionTuple(combination.rows[comboIndex], syntheticConcept, combo, multimorbidityRowFormatIndex),
      combination
    );
  }

  function aggregateMultimorbidityRows(rows, combination, combo) {
    if (rows.length === 0) {
      return null;
    }
    const aggregateConcept = {
      concept_id: combination.key,
      level: 2,
      depth_in_kind: 1,
      pt: combination.label,
      prevalence_score: combination.prevalence_score
    };
    return attachMultimorbidityFields(aggregateConditionRows(rows, aggregateConcept, combo), combination);
  }

  function getMultimorbidityRow(conditionIds, comboInput) {
    const canonicalIds = canonicalConditionIdsForMultimorbidity(conditionIds);
    if (canonicalIds.length < 2) {
      return null;
    }
    const combinationKey = canonicalConditionSetKey(canonicalIds);
    const combination = multimorbidityCombinationByKey.get(combinationKey);
    if (!combination) {
      return null;
    }

    const combo = normalizeComboInput(comboInput, metricAxes, modelVersion);
    const cacheKey = `${combinationKey}|${makeMetricKey(combinationKey, combo)}`;
    if (multimorbidityCache.has(cacheKey)) {
      const cached = multimorbidityCache.get(cacheKey);
      return cached === MISSING_METRIC ? null : cached;
    }

    const exactComboIndex = multimorbidityComboIndexByKey.get(makeComboKeyWithoutModel(combo));
    if (Number.isInteger(exactComboIndex)) {
      const row = decodeMultimorbidityRowAtIndex(combination, combo, exactComboIndex);
      multimorbidityCache.set(cacheKey, row || MISSING_METRIC);
      return row;
    }

    const expanded = expandedMultimorbidityCombosFor(combo);
    if (expanded.length === 0) {
      const allCombo = {
        ...combo,
        age_lens: AGE_ALL_VALUE,
        sex_lens: SEX_ALL_VALUE,
        ethnicity_lens: ETHNICITY_ALL_VALUE
      };
      const allComboIndex = multimorbidityComboIndexByKey.get(makeComboKeyWithoutModel(allCombo));
      if (Number.isInteger(allComboIndex)) {
        const row = decodeMultimorbidityRowAtIndex(combination, combo, allComboIndex);
        multimorbidityCache.set(cacheKey, row || MISSING_METRIC);
        return row;
      }
      multimorbidityCache.set(cacheKey, MISSING_METRIC);
      return null;
    }

    const expandedRows = expanded
      .map(({ combo: expandedCombo, comboIndex }) => decodeMultimorbidityRowAtIndex(combination, expandedCombo, comboIndex))
      .filter(Boolean);
    const row = aggregateMultimorbidityRows(expandedRows, combination, combo);
    multimorbidityCache.set(cacheKey, row || MISSING_METRIC);
    return row;
  }

  function getMultimorbidityCandidateIds(selectedConditionIds = []) {
    const selectedIds = canonicalConditionIdsForMultimorbidity(selectedConditionIds);
    const selectedSet = new Set(selectedIds);
    const candidates = new Set();

    multimorbidityCombinationByKey.forEach((combination) => {
      if (selectedIds.length === 0) {
        combination.condition_ids.forEach((conditionId) => candidates.add(conditionId));
        return;
      }
      if (combination.condition_ids.length !== selectedIds.length + 1) {
        return;
      }
      if (!conditionSetContainsAll(combination.condition_ids, selectedIds)) {
        return;
      }
      combination.condition_ids.forEach((conditionId) => {
        if (!selectedSet.has(conditionId)) {
          candidates.add(conditionId);
        }
      });
    });

    return Array.from(candidates).sort((a, b) => {
      const conceptA = conceptById.get(a);
      const conceptB = conceptById.get(b);
      return String(conceptA?.pt || a).localeCompare(String(conceptB?.pt || b));
    });
  }

  function getMultimorbidityConditionDisplayRow(conditionId, selectedConditionIds, comboInput, viewMode = 'Overall') {
    const canonicalIds = canonicalConditionIdsForMultimorbidity([conditionId]);
    const candidateId = canonicalIds[0] || null;
    if (!candidateId) {
      return null;
    }

    const selectedIds = canonicalConditionIdsForMultimorbidity(selectedConditionIds);
    if (selectedIds.includes(candidateId)) {
      return selectedIds.length >= 2 ? getMultimorbidityRow(selectedIds, comboInput) : null;
    }

    if (selectedIds.length > 0) {
      return getMultimorbidityRow([...selectedIds, candidateId], comboInput);
    }

    const rows = [];
    multimorbidityCombinationByKey.forEach((combination) => {
      if (!combination.condition_ids.includes(candidateId)) {
        return;
      }
      const row = getMultimorbidityRow(combination.condition_ids, comboInput);
      if (row) {
        rows.push(row);
      }
    });
    return weakestMetricRow(rows, viewMode);
  }

  function topLevelConditionIdsForConcept(concept) {
    if (!concept) {
      return [];
    }
    if (concept.level === 2) {
      return canonicalConditionIdsForMultimorbidity([concept.concept_id]);
    }
    if (concept.level === 1) {
      return conditionConceptIdsByBlockId.get(concept.concept_id) || [];
    }
    if (concept.level === 0) {
      return conditionConceptIdsByChapterId.get(concept.concept_id) || [];
    }
    return [];
  }

  function getMultimorbidityDisplayRow(conceptId, selectedConditionIds, comboInput, viewMode = 'Overall') {
    const concept = conceptById.get(conceptId);
    if (!concept || multimorbidityCombinationByKey.size === 0) {
      return null;
    }
    if (concept.level === 2) {
      return getMultimorbidityConditionDisplayRow(concept.concept_id, selectedConditionIds, comboInput, viewMode);
    }

    const rows = topLevelConditionIdsForConcept(concept)
      .map((conditionId) => getMultimorbidityConditionDisplayRow(conditionId, selectedConditionIds, comboInput, viewMode))
      .filter(Boolean);
    return weakestMetricRow(rows, viewMode);
  }

  function materializeAllMetrics() {
    const rows = {};
    concepts.forEach((concept) => {
      comboDefinitions.forEach((combo) => {
        const comboWithModel = { ...combo, model_version: modelVersion };
        const row = getMetricRow(concept.concept_id, comboWithModel);
        if (row) {
          rows[makeMetricKey(concept.concept_id, comboWithModel)] = row;
        }
      });
    });
    return rows;
  }

  const metricsByKey = new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop !== 'string') {
          return undefined;
        }
        const split = prop.split('|');
        if (split.length < 5) {
          return undefined;
        }
        const conceptId = split[0];
        const task_mode = split[1];
        const context = split[2];
        const model_version = split[split.length - 1];
        const lens = split.slice(3, split.length - 1).join('|');
        const lensParts = lens.split('|').map((part) => part.trim());
        if (lensParts.length !== 3) {
          return undefined;
        }
        return getMetricRow(conceptId, {
          task_mode,
          context,
          age_lens: lensParts[0],
          sex_lens: lensParts[1],
          ethnicity_lens: lensParts[2],
          model_version
        });
      }
    }
  );

  const topLevelConditions = concepts.filter((concept) => concept.level === 2 && conceptDepthInKind(concept) === 1);
  const summaryCombo = {
    task_mode: metricAxes.task_mode[0],
    context: metricAxes.context[0],
    age_lens: metricAxes.age_lens[0],
    sex_lens: metricAxes.sex_lens[0],
    ethnicity_lens: metricAxes.ethnicity_lens[0],
    model_version: modelVersion
  };

  const dataset = {
    meta: {
      ...(baseData.meta || {}),
      source: 'table-backed',
      tableGeneratedAt: baseData.generated_at,
      prevalenceDatasetId: prevalenceData.dataset_id,
      prevalenceGeneratedAt: prevalenceData.generated_at,
      modelVersion: modelVersion,
      modelUseCase: configuredUseCase || metricAxes.task_mode[0] || null
    },
    concepts,
    tiles: [],
    metricAxes,
    metricsByKey,
    getMetricRow,
    getCanonicalConditionId: (conditionId) => {
      const concept = conceptById.get(conditionId);
      return concept && concept.level === 2 ? canonicalConditionId(concept, conceptById) : null;
    },
    getMultimorbidityRow,
    getMultimorbidityDisplayRow,
    getMultimorbidityCandidateIds,
    hasMultimorbidityData: multimorbidityCombinationByKey.size > 0,
    metrics: summarizeDataset({
      topLevelConditions,
      getMetricRow,
      combo: summaryCombo
    }),
    __comboDefinitions: comboDefinitions,
    __activeModelVersion: modelVersion,
    __materializeMetrics: materializeAllMetrics,
    __cacheSize: () => metricCache.size,
    __multimorbidityCombinationCount: multimorbidityCombinationByKey.size,
    __mappings: {
      chapterConceptIds,
      blockConceptIdsByChapterId,
      conditionConceptIdsByBlockId,
      conditionConceptIdsByChapterId
    }
  };

  return dataset;
}

export function exportTableDatasetJson(dataset, spacing = 2) {
  const payload = {
    meta: dataset.meta,
    concepts: dataset.concepts,
    tiles: dataset.tiles,
    metricAxes: {
      ...(dataset.metricAxes || {}),
      model_version: [dataset.__activeModelVersion].filter(Boolean)
    },
    metricsByKey:
      typeof dataset.__materializeMetrics === 'function'
        ? dataset.__materializeMetrics()
        : dataset.metricsByKey || {},
    metrics: dataset.metrics
  };

  return JSON.stringify(payload, null, spacing);
}

export function downloadTableDatasetJson(dataset, filename = 'atlas-table-dataset.json') {
  const json = exportTableDatasetJson(dataset);
  if (typeof window === 'undefined') {
    return json;
  }

  const blob = new Blob([json], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
  return json;
}
