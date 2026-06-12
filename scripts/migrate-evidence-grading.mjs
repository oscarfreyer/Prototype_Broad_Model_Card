import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  deriveEvidenceGrade,
  estimatePeerReviewedStudyCount,
  estimateStudyCountFromSampleSize,
  inferValidationTypeFromEvidenceGrade,
  isEvidenceWeakGrade,
  normalizeValidationType
} from '../src/utils/grading.js';
import { normalizePrevalenceValue } from '../src/data/prevalenceTiers.js';

const ROOT = process.cwd();
const TABLES_ROOT = path.join(ROOT, 'public', 'data', 'tables');
const MODELS_DIR = path.join(TABLES_ROOT, 'models');
const ATLAS_PATH = path.join(TABLES_ROOT, 'atlas-base.json');
const PREVALENCE_PATH = path.join(TABLES_ROOT, 'prevalence_by_code.json');

const NEW_ROW_FORMAT = [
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
];

function parseNullableNumber(value) {
  if (value == null || value === '') {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseNullableInteger(value) {
  if (value == null || value === '') {
    return null;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  return Math.round(parsed);
}

function tupleValue(tuple, rowFormatIndex, key, fallbackIndex = null) {
  const explicitIndex = rowFormatIndex.get(key);
  if (Number.isInteger(explicitIndex) && explicitIndex >= 0 && explicitIndex < tuple.length) {
    return tuple[explicitIndex];
  }
  if (Number.isInteger(fallbackIndex) && fallbackIndex >= 0 && fallbackIndex < tuple.length) {
    return tuple[fallbackIndex];
  }
  return undefined;
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function writeJson(filePath, payload) {
  await fs.writeFile(filePath, `${JSON.stringify(payload)}\n`, 'utf8');
}

function normalizeTuple({
  tuple,
  rowFormatIndex,
  concept,
  combo,
  prevalence
}) {
  const perf = parseNullableNumber(tupleValue(tuple, rowFormatIndex, 'perf', 0));
  const ciLow = parseNullableNumber(tupleValue(tuple, rowFormatIndex, 'ci_low', 1));
  const ciHigh = parseNullableNumber(tupleValue(tuple, rowFormatIndex, 'ci_high', 2));
  const nSamplesRaw = parseNullableInteger(tupleValue(tuple, rowFormatIndex, 'n_samples', 4));
  const nSitesRaw = parseNullableInteger(tupleValue(tuple, rowFormatIndex, 'n_sites', 5));
  const nStudiesRaw = parseNullableInteger(tupleValue(tuple, rowFormatIndex, 'n_studies', null));
  const peerReviewedRaw = parseNullableInteger(tupleValue(tuple, rowFormatIndex, 'peer_reviewed_studies', null));
  const legacyEvidenceGrade = String(tupleValue(tuple, rowFormatIndex, 'evidence_grade', 3) || '').trim() || null;
  const rawValidationType =
    tupleValue(tuple, rowFormatIndex, 'validation_type', null) ??
    tupleValue(tuple, rowFormatIndex, 'validation_level', 9) ??
    null;
  const inIntendedUseFlag = tupleValue(tuple, rowFormatIndex, 'in_intended_use', 6);
  const inIntendedUse = inIntendedUseFlag === 1 || inIntendedUseFlag === '1' || inIntendedUseFlag === true;
  const intendedUseCoverage = parseNullableNumber(tupleValue(tuple, rowFormatIndex, 'intended_use_coverage', 7));
  const intendedUseLevel = String(tupleValue(tuple, rowFormatIndex, 'intended_use_level', 8) || '').trim() || 'out_of_scope';
  const warningsRaw =
    tupleValue(tuple, rowFormatIndex, 'warnings', null) ??
    (Array.isArray(tuple[10]) ? tuple[10] : tuple[tuple.length - 1]);
  const warningsSet = new Set(Array.isArray(warningsRaw) ? warningsRaw : []);
  const explicitNoPerformance = warningsSet.has('no_performance_data');
  const hasPerformance = !explicitNoPerformance && Number.isFinite(perf);
  const normalizedPerf = hasPerformance ? perf : null;
  const normalizedCiLow = hasPerformance ? ciLow : null;
  const normalizedCiHigh = hasPerformance ? ciHigh : null;
  const nSamples = Number.isFinite(nSamplesRaw) ? Math.max(24, nSamplesRaw) : null;
  const nSites = Number.isFinite(nSitesRaw) ? Math.max(1, nSitesRaw) : null;

  let validationType = normalizeValidationType(rawValidationType);
  if (!validationType) {
    validationType = inferValidationTypeFromEvidenceGrade(legacyEvidenceGrade);
  }

  const hasValidationData =
    hasPerformance &&
    Boolean(validationType) &&
    !warningsSet.has('no_validation_data');

  let nStudies = null;
  let peerReviewedStudies = null;
  let evidenceGrade = null;

  if (hasValidationData) {
    nStudies =
      Number.isFinite(nStudiesRaw) && nStudiesRaw > 0
        ? nStudiesRaw
        : estimateStudyCountFromSampleSize(nSamples, validationType || 'benchmark');
    if (!Number.isFinite(nStudies) || nStudies <= 0) {
      nStudies = 1;
    }

    peerReviewedStudies =
      Number.isFinite(peerReviewedRaw) && peerReviewedRaw >= 0
        ? Math.min(nStudies, peerReviewedRaw)
        : estimatePeerReviewedStudyCount({
            n_studies: nStudies,
            validation_type: validationType
          });
    if (!Number.isFinite(peerReviewedStudies)) {
      peerReviewedStudies = 0;
    }

    evidenceGrade = deriveEvidenceGrade({
      validation_type: validationType,
      n_studies: nStudies,
      n_sites: nSites,
      peer_reviewed_studies: peerReviewedStudies,
      n_samples: nSamples,
      prevalence_score: prevalence,
      task_mode: combo?.task_mode || '',
      chapter_no: concept?.chapter_no || '',
      rareIsland: false
    });
  }

  if (!hasPerformance) {
    warningsSet.add('no_performance_data');
  }
  if (hasPerformance && !hasValidationData) {
    warningsSet.add('no_validation_data');
  }
  if (hasValidationData && isEvidenceWeakGrade(evidenceGrade)) {
    warningsSet.add('limited_validation_depth');
  }

  return [
    normalizedPerf,
    normalizedCiLow,
    normalizedCiHigh,
    evidenceGrade,
    nSamples,
    nSites,
    nStudies,
    peerReviewedStudies,
    hasValidationData ? validationType : null,
    inIntendedUse ? 1 : 0,
    Number.isFinite(intendedUseCoverage) ? intendedUseCoverage : inIntendedUse ? 1 : 0,
    intendedUseLevel,
    Array.from(warningsSet).sort()
  ];
}

async function main() {
  const [atlas, prevalencePayload] = await Promise.all([readJson(ATLAS_PATH), readJson(PREVALENCE_PATH)]);
  const conceptById = new Map((atlas.concepts || []).map((concept) => [concept.concept_id, concept]));
  const prevalenceByCode = prevalencePayload?.scores_by_code || {};
  const modelFiles = (await fs.readdir(MODELS_DIR)).filter((fileName) => fileName.endsWith('.metrics.json'));
  const now = new Date().toISOString();

  for (const fileName of modelFiles) {
    const filePath = path.join(MODELS_DIR, fileName);
    const payload = await readJson(filePath);
    const rowFormatIndex = new Map(
      (Array.isArray(payload.row_format) ? payload.row_format : []).map((entry, index) => [
        String(entry || ''),
        index
      ])
    );
    const comboDefinitions = Array.isArray(payload.combo_definitions) ? payload.combo_definitions : [];
    const rowsByConditionId = payload.rows_by_condition_id || {};

    Object.keys(rowsByConditionId).forEach((conditionId) => {
      const concept = conceptById.get(conditionId);
      const prevalence = normalizePrevalenceValue(prevalenceByCode[conditionId], {
        fallback: Number.isFinite(concept?.prevalence_score) ? concept.prevalence_score : 0.3
      });
      const tuples = Array.isArray(rowsByConditionId[conditionId]) ? rowsByConditionId[conditionId] : [];
      rowsByConditionId[conditionId] = tuples.map((tuple, index) =>
        normalizeTuple({
          tuple,
          rowFormatIndex,
          concept,
          combo: comboDefinitions[index] || { task_mode: payload.use_case || '' },
          prevalence
        })
      );
    });

    payload.generated_at = now;
    payload.row_format = NEW_ROW_FORMAT;
    payload.rows_by_condition_id = rowsByConditionId;
    await writeJson(filePath, payload);
  }

  console.log(`Migrated ${modelFiles.length} metrics files to A-F evidence schema.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
