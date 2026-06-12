import { ICD11_CHAPTER_HIERARCHY, ICD11_HIERARCHY_META } from './icd11Hierarchy.js';
import { ICD11_HIGH_DEPTH_CATEGORIES_BY_BLOCK } from './icd11HighDepthCategories.js';
import { DEFAULT_MODEL_VERSION, MODEL_EFFECTS_BY_VERSION, MODEL_VERSION_OPTIONS } from './config/modelRegistry.js';
import { PREVALENCE_BY_CODE, PREVALENCE_BY_CODE_DATASET } from './config/prevalenceByCode.js';
import { validateDataConfig } from './config/validateDataConfig.js';
import { normalizePrevalenceValue } from './prevalenceTiers.js';
import {
  EVIDENCE_GRADE_SCORES,
  VALIDATION_TYPE_SCORES,
  deriveEvidenceGrade,
  estimatePeerReviewedStudyCount,
  estimateStudyCountFromSampleSize,
  isEvidenceWeakGrade,
  normalizeValidationType
} from '../utils/grading.js';

validateDataConfig();

const TASK_MODES = ['Clinician Facing CDSS', 'Discharge letter generation'];
const CONTEXTS = ['Clinical'];
const AGE_LENSES = ['All ages', 'Age 0-17', 'Age 18-39', 'Age 40-64', 'Age 65+'];
const SEX_LENSES = ['All sexes', 'Sex Female', 'Sex Male'];
const ETHNICITY_LENSES = [
  'All ethnicities',
  'Ethnicity White',
  'Ethnicity Black',
  'Ethnicity Hispanic',
  'Ethnicity Asian',
  'Ethnicity Other'
];

const DEFAULT_TILE_VIEW = {
  task_mode: 'Discharge letter generation',
  context: 'Clinical',
  age_lens: 'All ages',
  sex_lens: 'All sexes',
  ethnicity_lens: 'All ethnicities',
  model_version: DEFAULT_MODEL_VERSION
};

const CHAPTER_BASE_PERF_BY_NO = {
  '02': 0.72,
  '06': 0.65,
  '08': 0.7,
  '11': 0.77,
  '12': 0.74
};

const TASK_EFFECTS = {
  'Clinician Facing CDSS': { perf: -0.085, evidence: 0.92, ci: 0.013 },
  'Discharge letter generation': { perf: 0.032, evidence: 1.07, ci: -0.004 }
};

const AGE_EFFECTS = {
  'All ages': { perf: 0, evidence: 1, ci: 0 },
  'Age 0-17': { perf: -0.014, evidence: 0.78, ci: 0.012 },
  'Age 18-39': { perf: 0.012, evidence: 1.02, ci: -0.003 },
  'Age 40-64': { perf: 0, evidence: 1, ci: 0 },
  'Age 65+': { perf: -0.02, evidence: 0.89, ci: 0.011 }
};

const SEX_EFFECTS = {
  'All sexes': { perf: 0, evidence: 1, ci: 0 },
  'Sex Female': { perf: 0, evidence: 0.985, ci: 0.001 },
  'Sex Male': { perf: 0, evidence: 0.985, ci: 0.001 }
};

const ETHNICITY_EFFECTS = {
  'All ethnicities': { perf: 0, evidence: 1, ci: 0 },
  'Ethnicity White': { perf: 0.004, evidence: 1.01, ci: -0.001 },
  'Ethnicity Black': { perf: -0.012, evidence: 0.93, ci: 0.006 },
  'Ethnicity Hispanic': { perf: -0.008, evidence: 0.95, ci: 0.004 },
  'Ethnicity Asian': { perf: 0.003, evidence: 0.99, ci: 0.001 },
  'Ethnicity Other': { perf: -0.01, evidence: 0.91, ci: 0.007 }
};

const AGE_SEGMENT_LENSES = AGE_LENSES.filter((lens) => lens !== 'All ages');
const SEX_SEGMENT_LENSES = SEX_LENSES.filter((lens) => lens !== 'All sexes');
const ETHNICITY_SEGMENT_LENSES = ETHNICITY_LENSES.filter((lens) => lens !== 'All ethnicities');
const INTENDED_USE_LEVELS = ['not_covered', 'low', 'middle', 'large', 'full'];

function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(input) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function stemCode(code) {
  if (!code || !code.includes('.')) {
    return code || null;
  }
  return code.replace(/\.[^.]+$/, '');
}

function keyedRng(seed, ...parts) {
  let combined = seed >>> 0;
  parts.forEach((part) => {
    combined ^= hashString(String(part));
    combined = Math.imul(combined, 2654435761) >>> 0;
  });
  return mulberry32(combined >>> 0);
}

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function round(value, digits = 3) {
  return Number(value.toFixed(digits));
}

function prevalenceScoreForCode(conditionId) {
  const value = normalizePrevalenceValue(PREVALENCE_BY_CODE[conditionId], {
    min: PREVALENCE_BY_CODE_DATASET.min_score,
    max: PREVALENCE_BY_CODE_DATASET.max_score,
    fallback: null
  });
  if (!Number.isFinite(value)) {
    throw new Error(`Missing prevalence score for condition code "${conditionId}" in ${PREVALENCE_BY_CODE_DATASET.dataset_id}.`);
  }
  return round(value, 4);
}

function shuffleArray(values, rng) {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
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

function buildDemographicSegmentKey(age_lens, sex_lens, ethnicity_lens) {
  return `${age_lens}|${sex_lens}|${ethnicity_lens}`;
}

function intendedUseLevelFromCoverage(coverage) {
  const bounded = clamp(coverage, 0, 1);
  if (bounded <= 0) {
    return 'not_covered';
  }
  if (bounded < 0.3) {
    return 'low';
  }
  if (bounded < 0.6) {
    return 'middle';
  }
  if (bounded < 0.9999) {
    return 'large';
  }
  return 'full';
}

function lensLabelFromCombo(combo) {
  return `${combo.age_lens} | ${combo.sex_lens} | ${combo.ethnicity_lens}`;
}

function buildMetricCombos() {
  const combos = [];
  TASK_MODES.forEach((task_mode) => {
    CONTEXTS.forEach((context) => {
      AGE_LENSES.forEach((age_lens) => {
        SEX_LENSES.forEach((sex_lens) => {
          ETHNICITY_LENSES.forEach((ethnicity_lens) => {
            MODEL_VERSION_OPTIONS.forEach((model_version) => {
              combos.push({ task_mode, context, age_lens, sex_lens, ethnicity_lens, model_version });
            });
          });
        });
      });
    });
  });
  return combos;
}

function makeMetricKey(conceptId, combo) {
  return `${conceptId}|${combo.task_mode}|${combo.context}|${lensLabelFromCombo(combo)}|${combo.model_version}`;
}

function makeComboKey(combo) {
  return `${combo.task_mode}|${combo.context}|${combo.age_lens}|${combo.sex_lens}|${combo.ethnicity_lens}|${combo.model_version}`;
}

function normalizeComboInput(input) {
  if (!input) {
    return { ...DEFAULT_TILE_VIEW };
  }

  return {
    task_mode: TASK_MODES.includes(input.task_mode) ? input.task_mode : DEFAULT_TILE_VIEW.task_mode,
    context: CONTEXTS.includes(input.context) ? input.context : DEFAULT_TILE_VIEW.context,
    age_lens: AGE_LENSES.includes(input.age_lens) ? input.age_lens : DEFAULT_TILE_VIEW.age_lens,
    sex_lens: SEX_LENSES.includes(input.sex_lens) ? input.sex_lens : DEFAULT_TILE_VIEW.sex_lens,
    ethnicity_lens: ETHNICITY_LENSES.includes(input.ethnicity_lens)
      ? input.ethnicity_lens
      : DEFAULT_TILE_VIEW.ethnicity_lens,
    model_version: MODEL_VERSION_OPTIONS.includes(input.model_version)
      ? input.model_version
      : DEFAULT_TILE_VIEW.model_version
  };
}

function parseMetricLookupKey(key) {
  if (typeof key !== 'string' || !key.length) {
    return null;
  }

  const first = key.indexOf('|');
  const second = key.indexOf('|', first + 1);
  const third = key.indexOf('|', second + 1);
  const last = key.lastIndexOf('|');

  if (first <= 0 || second <= first || third <= second || last <= third) {
    return null;
  }

  const conceptId = key.slice(0, first);
  const task_mode = key.slice(first + 1, second);
  const context = key.slice(second + 1, third);
  const lensLabel = key.slice(third + 1, last);
  const model_version = key.slice(last + 1);
  const lensParts = lensLabel.split(' | ');

  return {
    conceptId,
    combo: normalizeComboInput({
      task_mode,
      context,
      age_lens: lensParts[0],
      sex_lens: lensParts[1],
      ethnicity_lens: lensParts[2],
      model_version
    })
  };
}

function deriveValidationType({ combo, inIntendedUse, chapterNo, rareIsland, rng }) {
  const roll = rng();

  if (!inIntendedUse) {
    if (roll < 0.42) {
      return 'benchmark';
    }
    if (roll < 0.72) {
      return 'vignette_study';
    }
    return 'simulation_study';
  }

  if (combo.task_mode === 'Clinician Facing CDSS') {
    if (chapterNo === '06' || rareIsland) {
      if (roll < 0.4) {
        return 'clinical_study_single_site';
      }
      if (roll < 0.76) {
        return 'benchmark';
      }
      return 'vignette_study';
    }

    if (roll < 0.52) {
      return 'clinical_study_multisite';
    }
    if (roll < 0.74) {
      return 'clinical_study_single_site';
    }
    if (roll < 0.9) {
      return 'benchmark';
    }
    return 'vignette_study';
  }

  if (roll < 0.3) {
    return 'benchmark';
  }
  if (roll < 0.6) {
    return 'vignette_study';
  }
  if (roll < 0.82) {
    return 'clinical_study_single_site';
  }
  return 'simulation_study';
}

function deriveEvidenceDetails({
  combo,
  chapterNo,
  inIntendedUse,
  rareIsland,
  n_samples,
  n_sites,
  prevalenceScore,
  rng
}) {
  const validation_type = normalizeValidationType(
    deriveValidationType({
      combo,
      inIntendedUse,
      chapterNo,
      rareIsland,
      rng
    })
  );

  let n_studies = estimateStudyCountFromSampleSize(n_samples, validation_type);
  if (!Number.isFinite(n_studies)) {
    n_studies = 1;
  }
  if (validation_type === 'clinical_study_multisite') {
    n_studies += Math.round(rng() * 3);
  } else if (validation_type === 'simulation_study' || validation_type === 'internal_test') {
    n_studies = Math.max(1, n_studies - 1);
  }
  n_studies = Math.max(1, n_studies);

  let peer_reviewed_studies = estimatePeerReviewedStudyCount({
    n_studies,
    validation_type
  });
  if (!Number.isFinite(peer_reviewed_studies)) {
    peer_reviewed_studies = 0;
  }
  if (rareIsland) {
    peer_reviewed_studies = Math.max(0, peer_reviewed_studies - 1);
  }
  peer_reviewed_studies = clamp(
    peer_reviewed_studies + Math.round((rng() - 0.5) * 2),
    0,
    n_studies
  );

  const evidence_grade = deriveEvidenceGrade({
    validation_type,
    n_studies,
    n_sites,
    peer_reviewed_studies,
    n_samples,
    prevalence_score: prevalenceScore,
    task_mode: combo.task_mode,
    chapter_no: chapterNo,
    rareIsland
  });

  return {
    validation_type,
    n_studies,
    peer_reviewed_studies,
    evidence_grade
  };
}

function buildWarnings({
  inIntendedUse,
  task_mode,
  chapter_no,
  prevalenceScore,
  rareIsland,
  evidenceGrade,
  ciWidth,
  perf
}) {
  const warnings = [];

  if (!inIntendedUse) {
    warnings.push('out_of_scope_group');
  }
  if (task_mode === 'Clinician Facing CDSS') {
    warnings.push('clinician_review_required');
  }
  if (chapter_no === '06' && task_mode === 'Clinician Facing CDSS') {
    warnings.push('mental_disorders_high_variance');
  }
  if (prevalenceScore < 0.15 && !rareIsland) {
    warnings.push('rare_condition_low_support');
  }
  if (isEvidenceWeakGrade(evidenceGrade)) {
    warnings.push('limited_validation_depth');
  }
  if (ciWidth > 0.14) {
    warnings.push('wide_confidence_interval');
  }
  if (perf < 0.62) {
    warnings.push('performance_below_target');
  }

  return Array.from(new Set(warnings));
}

function buildConcepts(seed) {
  const concepts = [];
  const conceptById = new Map();

  const chapterConcepts = [];
  const blockConcepts = [];
  const categoryConcepts = [];
  const highDepthCategoryConcepts = [];

  const chapterConceptIds = [];
  const blockConceptIdsByChapterId = new Map();
  const conditionConceptIdsByBlockId = new Map();
  const conditionConceptIdsByChapterId = new Map();

  ICD11_CHAPTER_HIERARCHY.forEach((chapter, chapterIndex) => {
    const chapterConceptId = `CH-${chapter.chapterNo}`;
    const chapterLabel = chapter.chapterLabel;

    const chapterConcept = {
      concept_id: chapterConceptId,
      parent_id: null,
      level: 0,
      chapter: chapterLabel,
      specialty: chapterLabel,
      chapter_no: chapter.chapterNo,
      group: null,
      subgroup: null,
      block_id: null,
      fsn: `${chapterLabel} (ICD-11 chapter)`,
      pt: chapterLabel,
      prevalence_score: null,
      icd11_code: chapter.chapterNo,
      semanticTag: 'chapter',
      sort_order: chapterIndex + 1
    };

    if (conceptById.has(chapterConceptId)) {
      throw new Error(`Duplicate chapter concept_id: ${chapterConceptId}`);
    }

    concepts.push(chapterConcept);
    chapterConcepts.push(chapterConcept);
    chapterConceptIds.push(chapterConceptId);
    conceptById.set(chapterConceptId, chapterConcept);

    const chapterBlockIds = [];
    const chapterConditionIds = [];

    chapter.blocks.forEach((block, blockIndex) => {
      const blockConceptId = `BLK-${chapter.chapterNo}-${block.blockId}`;

      const blockConcept = {
        concept_id: blockConceptId,
        parent_id: chapterConceptId,
        level: 1,
        chapter: chapterLabel,
        specialty: chapterLabel,
        chapter_no: chapter.chapterNo,
        group: block.blockTitle,
        subgroup: block.blockTitle,
        block_id: block.blockId,
        fsn: `${block.blockTitle} (${chapterLabel} block ${block.blockId})`,
        pt: block.blockTitle,
        prevalence_score: null,
        icd11_code: block.blockId,
        semanticTag: 'block',
        sort_order: (chapterIndex + 1) * 1000 + (blockIndex + 1)
      };

      if (conceptById.has(blockConceptId)) {
        throw new Error(`Duplicate block concept_id: ${blockConceptId}`);
      }

      concepts.push(blockConcept);
      blockConcepts.push(blockConcept);
      chapterBlockIds.push(blockConceptId);
      conceptById.set(blockConceptId, blockConcept);

      const blockConditionIds = [];

      block.categories.forEach((category, categoryIndex) => {
        const conditionId = category.code;
        if (conceptById.has(conditionId)) {
          throw new Error(`Duplicate category concept_id: ${conditionId}`);
        }

        const prevalenceScore = prevalenceScoreForCode(conditionId);

        const conditionConcept = {
          concept_id: conditionId,
          parent_id: blockConceptId,
          level: 2,
          depth_in_kind: 1,
          is_high_depth: false,
          metric_anchor_id: conditionId,
          chapter: chapterLabel,
          specialty: chapterLabel,
          chapter_no: chapter.chapterNo,
          group: block.blockTitle,
          subgroup: block.blockTitle,
          block_id: block.blockId,
          fsn: `${category.title} (ICD-11 category ${conditionId})`,
          pt: category.title,
          prevalence_score: prevalenceScore,
          icd11_code: conditionId,
          semanticTag: 'category',
          sort_order: (chapterIndex + 1) * 1000000 + (blockIndex + 1) * 1000 + (categoryIndex + 1)
        };

        concepts.push(conditionConcept);
        categoryConcepts.push(conditionConcept);
        conceptById.set(conditionId, conditionConcept);
        blockConditionIds.push(conditionId);
        chapterConditionIds.push(conditionId);
      });

      const highDepthCategories = ICD11_HIGH_DEPTH_CATEGORIES_BY_BLOCK[block.blockId] || [];
      highDepthCategories.forEach(([conditionId, title, depthInKind, anchorCode], highDepthIndex) => {
        if (conceptById.has(conditionId)) {
          return;
        }

        const prevalenceScore = prevalenceScoreForCode(conditionId);

        const conditionConcept = {
          concept_id: conditionId,
          parent_id: blockConceptId,
          level: 2,
          depth_in_kind: depthInKind,
          is_high_depth: true,
          metric_anchor_id: anchorCode || stemCode(conditionId),
          chapter: chapterLabel,
          specialty: chapterLabel,
          chapter_no: chapter.chapterNo,
          group: block.blockTitle,
          subgroup: block.blockTitle,
          block_id: block.blockId,
          fsn: `${title} (ICD-11 category ${conditionId})`,
          pt: title,
          prevalence_score: prevalenceScore,
          icd11_code: conditionId,
          semanticTag: 'category',
          sort_order:
            (chapterIndex + 1) * 1000000 +
            (blockIndex + 1) * 1000 +
            block.categories.length +
            (highDepthIndex + 1)
        };

        concepts.push(conditionConcept);
        highDepthCategoryConcepts.push(conditionConcept);
        conceptById.set(conditionId, conditionConcept);
      });

      conditionConceptIdsByBlockId.set(blockConceptId, blockConditionIds);
    });

    blockConceptIdsByChapterId.set(chapterConceptId, chapterBlockIds);
    conditionConceptIdsByChapterId.set(chapterConceptId, chapterConditionIds);
  });

  return {
    concepts,
    conceptById,
    chapterConcepts,
    blockConcepts,
    categoryConcepts,
    highDepthCategoryConcepts,
    chapterConceptIds,
    blockConceptIdsByChapterId,
    conditionConceptIdsByBlockId,
    conditionConceptIdsByChapterId
  };
}

function assertPrevalenceCoverage(concepts) {
  const requiredCodes = new Set(
    concepts.filter((concept) => concept.level === 2).map((concept) => concept.concept_id)
  );
  const providedCodes = Object.keys(PREVALENCE_BY_CODE);

  const missing = [];
  requiredCodes.forEach((code) => {
    if (!Object.prototype.hasOwnProperty.call(PREVALENCE_BY_CODE, code)) {
      missing.push(code);
    }
  });

  const extras = [];
  providedCodes.forEach((code) => {
    if (!requiredCodes.has(code)) {
      extras.push(code);
    }
  });

  if (missing.length || extras.length) {
    const preview = (codes) => codes.slice(0, 12).join(', ');
    throw new Error(
      [
        `Prevalence coverage mismatch for dataset ${PREVALENCE_BY_CODE_DATASET.dataset_id}.`,
        missing.length ? `Missing codes (${missing.length}): ${preview(missing)}` : null,
        extras.length ? `Extra codes (${extras.length}): ${preview(extras)}` : null
      ]
        .filter(Boolean)
        .join(' ')
    );
  }
}

function buildConditionIntendedUseProfiles(seed, categoryConcepts) {
  const profileByConditionId = new Map();

  categoryConcepts.forEach((condition) => {
    const baseRng = keyedRng(seed, 'intended-base', condition.concept_id);
    const chapterAdjustment = condition.chapter_no === '06' ? -0.08 : condition.chapter_no === '11' ? 0.04 : 0;
    const prevalenceAdjustment = (condition.prevalence_score - 0.5) * 0.36;
    const baseScore = clamp(0.46 + chapterAdjustment + prevalenceAdjustment + (baseRng() - 0.5) * 0.22, 0.08, 0.92);

    const ageBiasByLens = new Map();
    AGE_SEGMENT_LENSES.forEach((ageLens) => {
      const rng = keyedRng(seed, 'intended-age', condition.concept_id, ageLens);
      ageBiasByLens.set(ageLens, (rng() - 0.5) * 0.22);
    });

    const sexBiasByLens = new Map();
    SEX_SEGMENT_LENSES.forEach((sexLens) => {
      const rng = keyedRng(seed, 'intended-sex', condition.concept_id, sexLens);
      sexBiasByLens.set(sexLens, (rng() - 0.5) * 0.14);
    });

    const ethnicityBiasByLens = new Map();
    ETHNICITY_SEGMENT_LENSES.forEach((ethnicityLens) => {
      const rng = keyedRng(seed, 'intended-ethnicity', condition.concept_id, ethnicityLens);
      ethnicityBiasByLens.set(ethnicityLens, (rng() - 0.5) * 0.2);
    });

    const segmentInScopeByKey = new Map();

    AGE_SEGMENT_LENSES.forEach((ageLens) => {
      SEX_SEGMENT_LENSES.forEach((sexLens) => {
        ETHNICITY_SEGMENT_LENSES.forEach((ethnicityLens) => {
          const segmentKey = buildDemographicSegmentKey(ageLens, sexLens, ethnicityLens);
          const segmentRng = keyedRng(seed, 'intended-segment', condition.concept_id, segmentKey);
          const score =
            baseScore +
            (ageBiasByLens.get(ageLens) ?? 0) +
            (sexBiasByLens.get(sexLens) ?? 0) +
            (ethnicityBiasByLens.get(ethnicityLens) ?? 0) +
            (segmentRng() - 0.5) * 0.08;
          const inScope = score >= 0.5;
          segmentInScopeByKey.set(segmentKey, inScope);
        });
      });
    });

    profileByConditionId.set(condition.concept_id, segmentInScopeByKey);
  });

  return profileByConditionId;
}

function getCoverageForConditionAndCombo(segmentInScopeByKey, combo) {
  if (!segmentInScopeByKey) {
    return 0;
  }

  const ageLensValues = combo.age_lens === 'All ages' ? AGE_SEGMENT_LENSES : [combo.age_lens];
  const sexLensValues = combo.sex_lens === 'All sexes' ? SEX_SEGMENT_LENSES : [combo.sex_lens];
  const ethnicityLensValues =
    combo.ethnicity_lens === 'All ethnicities' ? ETHNICITY_SEGMENT_LENSES : [combo.ethnicity_lens];

  let total = 0;
  let inScope = 0;

  ageLensValues.forEach((ageLens) => {
    sexLensValues.forEach((sexLens) => {
      ethnicityLensValues.forEach((ethnicityLens) => {
        total += 1;
        const key = buildDemographicSegmentKey(ageLens, sexLens, ethnicityLens);
        if (segmentInScopeByKey.get(key)) {
          inScope += 1;
        }
      });
    });
  });

  return total ? inScope / total : 0;
}

function buildBlockBiases(seed, blockConcepts) {
  const blockPerfBiasById = new Map();
  const blockSexBiasById = new Map();
  const blockEthnicityBiasById = new Map();

  blockConcepts.forEach((blockConcept) => {
    const perfRng = keyedRng(seed, 'block-perf', blockConcept.concept_id);
    const sexRng = keyedRng(seed, 'block-sex', blockConcept.concept_id);
    const ethnicityRng = keyedRng(seed, 'block-ethnicity', blockConcept.concept_id);

    blockPerfBiasById.set(blockConcept.concept_id, round((perfRng() - 0.5) * 0.1, 4));
    blockSexBiasById.set(blockConcept.concept_id, round((sexRng() - 0.5) * 0.04, 4));
    blockEthnicityBiasById.set(blockConcept.concept_id, round((ethnicityRng() - 0.5) * 0.06, 4));
  });

  return { blockPerfBiasById, blockSexBiasById, blockEthnicityBiasById };
}

function buildRareIslandSet(seed, categoryConcepts) {
  const rareIslandSet = new Set();

  categoryConcepts.forEach((condition) => {
    if (condition.prevalence_score >= 0.2) {
      return;
    }

    const rng = keyedRng(seed, 'rare-island', condition.concept_id);
    if (rng() < 0.05) {
      rareIslandSet.add(condition.concept_id);
    }
  });

  return rareIslandSet;
}

function generateConditionMetricRow({
  condition,
  combo,
  seed,
  blockPerfBias,
  blockSexBias,
  blockEthnicityBias,
  inIntendedUse,
  intendedUseCoverage,
  intendedUseLevel,
  rareIsland
}) {
  const chapterNo = condition.chapter_no;
  const taskEffect = TASK_EFFECTS[combo.task_mode];
  const ageEffect = AGE_EFFECTS[combo.age_lens];
  const sexEffect = SEX_EFFECTS[combo.sex_lens];
  const ethnicityEffect = ETHNICITY_EFFECTS[combo.ethnicity_lens];
  const modelEffect = MODEL_EFFECTS_BY_VERSION[combo.model_version] || MODEL_EFFECTS_BY_VERSION[DEFAULT_MODEL_VERSION];

  const rowRng = keyedRng(
    seed,
    'metric-row',
    condition.concept_id,
    combo.task_mode,
    combo.context,
    combo.age_lens,
    combo.sex_lens,
    combo.ethnicity_lens,
    combo.model_version
  );

  const conditionBias = round((rowRng() - 0.5) * 0.06, 4);
  const stochasticPerf = round((rowRng() - 0.5) * 0.025, 4);

  let perf =
    (CHAPTER_BASE_PERF_BY_NO[chapterNo] ?? 0.68) +
    blockPerfBias +
    conditionBias +
    taskEffect.perf +
    ageEffect.perf +
    sexEffect.perf +
    ethnicityEffect.perf +
    modelEffect.perf +
    stochasticPerf +
    condition.prevalence_score * 0.16;

  if (combo.age_lens === 'Age 65+' && (chapterNo === '11' || chapterNo === '08')) {
    perf -= 0.03;
  }

  if (combo.sex_lens === 'Sex Female') {
    perf += blockSexBias * 0.9;
  }
  if (combo.sex_lens === 'Sex Male') {
    perf -= blockSexBias * 0.9;
  }

  if (combo.ethnicity_lens !== 'All ethnicities') {
    perf += blockEthnicityBias;
  }

  if (rareIsland) {
    perf += 0.2;
  }

  if (chapterNo === '06' && combo.task_mode === 'Clinician Facing CDSS') {
    perf -= 0.016;
  }

  perf = round(clamp(perf, 0.22, 0.98));

  let sampleScale =
    (170 + 820 * Math.pow(condition.prevalence_score, 1.35)) *
    taskEffect.evidence *
    ageEffect.evidence *
    sexEffect.evidence *
    ethnicityEffect.evidence *
    modelEffect.evidence;

  const sampleJitter = 0.88 + rowRng() * 0.24;
  const n_samples = Math.max(24, Math.round(sampleScale * sampleJitter));

  const siteBase = 1 + Math.floor(n_samples / 210);
  const n_sites = Math.max(1, siteBase + Math.floor(rowRng() * 3));

  const evidenceDetails = deriveEvidenceDetails({
    combo,
    chapterNo,
    inIntendedUse,
    rareIsland,
    n_samples,
    n_sites,
    prevalenceScore: condition.prevalence_score,
    rng: rowRng
  });
  const evidence_grade = evidenceDetails.evidence_grade;

  const evidenceCiAdjustment = {
    A: -0.012,
    B: -0.008,
    C: -0.004,
    D: 0.003,
    E: 0.01,
    F: 0.016
  };

  let halfWidth =
    0.035 +
    (1 - condition.prevalence_score) * 0.06 +
    taskEffect.ci +
    ageEffect.ci +
    sexEffect.ci +
    ethnicityEffect.ci +
    modelEffect.ci +
    evidenceCiAdjustment[evidence_grade] +
    (rowRng() - 0.5) * 0.01;

  if (chapterNo === '06' && combo.task_mode === 'Clinician Facing CDSS') {
    halfWidth += 0.02;
  }

  halfWidth = clamp(halfWidth, 0.015, 0.22);

  let ci_low = round(clamp(perf - halfWidth, 0, 1));
  let ci_high = round(clamp(perf + halfWidth, 0, 1));
  if (ci_low > perf) {
    ci_low = perf;
  }
  if (ci_high < perf) {
    ci_high = perf;
  }

  const warnings = buildWarnings({
    inIntendedUse,
    task_mode: combo.task_mode,
    chapter_no: chapterNo,
    prevalenceScore: condition.prevalence_score,
    rareIsland,
    evidenceGrade: evidence_grade,
    ciWidth: ci_high - ci_low,
    perf
  });

  return {
    concept_id: condition.concept_id,
    task_mode: combo.task_mode,
    context: combo.context,
    lens: lensLabelFromCombo(combo),
    model_version: combo.model_version,
    in_intended_use: inIntendedUse,
    intended_use_coverage: intendedUseCoverage,
    intended_use_level: intendedUseLevel,
    validation_type: evidenceDetails.validation_type,
    validation_level: evidenceDetails.validation_type,
    perf,
    ci_low,
    ci_high,
    evidence_grade,
    n_samples,
    n_sites,
    n_studies: evidenceDetails.n_studies,
    peer_reviewed_studies: evidenceDetails.peer_reviewed_studies,
    warnings
  };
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
  if (taskMode === 'Clinician Facing CDSS') {
    warnings.push('conservative_rollup_p20');
  }

  return Array.from(new Set(warnings)).sort();
}

function generateRollupMetricRow({ concept, combo, childConditions, childRows }) {
  const weights = childConditions.map((condition) => condition.prevalence_score);
  const childPerf = childRows.map((row) => row.perf);
  const intendedUseCoverage = round(
    clamp(
      weightedMean(
        childRows.map((row) => row.intended_use_coverage ?? (row.in_intended_use ? 1 : 0)),
        weights
      ),
      0,
      1
    ),
    4
  );
  const intendedUseLevel = intendedUseLevelFromCoverage(intendedUseCoverage);
  const inIntendedUse = intendedUseLevel !== 'not_covered';

  const perf =
    combo.task_mode === 'Clinician Facing CDSS'
      ? round(percentile(childPerf, 0.2))
      : round(weightedMean(childPerf, weights));

  const weightedPrevalence = weightedMean(
    childConditions.map((condition) => condition.prevalence_score),
    weights
  );

  const childHalfWidths = childRows.map((row) => (row.ci_high - row.ci_low) / 2);
  let halfWidth = weightedMean(childHalfWidths, weights);
  if (combo.task_mode === 'Clinician Facing CDSS') {
    halfWidth += 0.006;
  }

  let ci_low = round(clamp(perf - halfWidth, 0, 1));
  let ci_high = round(clamp(perf + halfWidth, 0, 1));
  if (ci_low > perf) {
    ci_low = perf;
  }
  if (ci_high < perf) {
    ci_high = perf;
  }

  const n_samples = Math.max(24, Math.round(weightedMean(childRows.map((row) => row.n_samples), weights)));
  const n_sites = Math.max(1, Math.round(weightedMean(childRows.map((row) => row.n_sites), weights)));
  const evidenceDetails = deriveEvidenceDetails({
    combo,
    chapterNo: concept.chapter_no,
    inIntendedUse,
    rareIsland: false,
    n_samples,
    n_sites,
    prevalenceScore: weightedPrevalence,
    rng: () => 0.5
  });
  const evidence_grade = evidenceDetails.evidence_grade;

  return {
    concept_id: concept.concept_id,
    task_mode: combo.task_mode,
    context: combo.context,
    lens: lensLabelFromCombo(combo),
    model_version: combo.model_version,
    in_intended_use: inIntendedUse,
    intended_use_coverage: intendedUseCoverage,
    intended_use_level: intendedUseLevel,
    validation_type: evidenceDetails.validation_type,
    validation_level: evidenceDetails.validation_type,
    perf,
    ci_low,
    ci_high,
    evidence_grade,
    n_samples,
    n_sites,
    n_studies: evidenceDetails.n_studies,
    peer_reviewed_studies: evidenceDetails.peer_reviewed_studies,
    warnings: aggregateWarnings(childRows, inIntendedUse, combo.task_mode)
  };
}

function createMetricsEngine({
  seed,
  conceptById,
  chapterConceptIds,
  blockConceptIdsByChapterId,
  conditionConceptIdsByBlockId,
  conditionConceptIdsByChapterId,
  chapterConcepts,
  blockConcepts,
  categoryConcepts
}) {
  const combos = buildMetricCombos();
  const comboByKey = new Map();
  combos.forEach((combo) => {
    comboByKey.set(makeComboKey(combo), combo);
  });

  const intendedUseProfileByConditionId = buildConditionIntendedUseProfiles(seed, categoryConcepts);
  const { blockPerfBiasById, blockSexBiasById, blockEthnicityBiasById } = buildBlockBiases(seed, blockConcepts);
  const rareIslandSet = buildRareIslandSet(seed, categoryConcepts);
  const metricCache = new Map();

  function getConditionRow(conditionConcept, combo) {
    const blockConceptId = conditionConcept.parent_id;
    const profile = intendedUseProfileByConditionId.get(conditionConcept.concept_id);
    const intendedUseCoverage = round(getCoverageForConditionAndCombo(profile, combo), 4);
    const intendedUseLevel = intendedUseLevelFromCoverage(intendedUseCoverage);
    const inIntendedUse = intendedUseLevel !== 'not_covered';

    return generateConditionMetricRow({
      condition: conditionConcept,
      combo,
      seed,
      blockPerfBias: blockPerfBiasById.get(blockConceptId) ?? 0,
      blockSexBias: blockSexBiasById.get(blockConceptId) ?? 0,
      blockEthnicityBias: blockEthnicityBiasById.get(blockConceptId) ?? 0,
      inIntendedUse,
      intendedUseCoverage,
      intendedUseLevel,
      rareIsland: rareIslandSet.has(conditionConcept.concept_id)
    });
  }

  function getHighDepthConditionRow(conditionConcept, combo) {
    const anchorId = conditionConcept.metric_anchor_id || stemCode(conditionConcept.concept_id);
    const anchorConcept = anchorId ? conceptById.get(anchorId) || null : null;
    const isAnchorTopLevel = anchorConcept && anchorConcept.level === 2 && (anchorConcept.depth_in_kind ?? 1) === 1;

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

    return getConditionRow(conditionConcept, combo);
  }

  function getBlockRow(blockConcept, combo) {
    const childConditionIds = conditionConceptIdsByBlockId.get(blockConcept.concept_id) || [];
    const childConditions = childConditionIds
      .map((id) => conceptById.get(id))
      .filter((concept) => concept && concept.level === 2 && (concept.depth_in_kind ?? 1) === 1);
    const childRows = childConditions.map((condition) => getMetricRow(condition.concept_id, combo));

    return generateRollupMetricRow({
      concept: blockConcept,
      combo,
      childConditions,
      childRows
    });
  }

  function getChapterRow(chapterConcept, combo) {
    const childConditionIds = conditionConceptIdsByChapterId.get(chapterConcept.concept_id) || [];
    const childConditions = childConditionIds
      .map((id) => conceptById.get(id))
      .filter((concept) => concept && concept.level === 2 && (concept.depth_in_kind ?? 1) === 1);
    const childRows = childConditions.map((condition) => getMetricRow(condition.concept_id, combo));

    return generateRollupMetricRow({
      concept: chapterConcept,
      combo,
      childConditions,
      childRows
    });
  }

  function normalizeCombo(comboInput) {
    const normalized = normalizeComboInput(comboInput);
    const comboKey = makeComboKey(normalized);
    return comboByKey.get(comboKey) || normalized;
  }

  function getMetricRow(conceptId, comboInput) {
    const concept = conceptById.get(conceptId);
    if (!concept) {
      return null;
    }

    const combo = normalizeCombo(comboInput);
    const key = makeMetricKey(conceptId, combo);
    const cached = metricCache.get(key);
    if (cached) {
      return cached;
    }

    let row;
    if (concept.level === 2) {
      if ((concept.depth_in_kind ?? 1) > 1) {
        row = getHighDepthConditionRow(concept, combo);
      } else {
        row = getConditionRow(concept, combo);
      }
    } else if (concept.level === 1) {
      row = getBlockRow(concept, combo);
    } else {
      row = getChapterRow(concept, combo);
    }

    metricCache.set(key, row);
    return row;
  }

  function materializeAllMetrics(concepts) {
    const rows = {};
    concepts.forEach((concept) => {
      combos.forEach((combo) => {
        rows[makeMetricKey(concept.concept_id, combo)] = getMetricRow(concept.concept_id, combo);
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

        const parsed = parseMetricLookupKey(prop);
        if (!parsed) {
          return undefined;
        }

        return getMetricRow(parsed.conceptId, parsed.combo);
      }
    }
  );

  const inScopeCountByChapterId = {};
  chapterConceptIds.forEach((chapterConceptId) => {
    const blockIds = blockConceptIdsByChapterId.get(chapterConceptId) || [];
    let count = 0;
    blockIds.forEach((blockId) => {
      const row = getMetricRow(blockId, DEFAULT_TILE_VIEW);
      if (row?.in_intended_use) {
        count += 1;
      }
    });
    inScopeCountByChapterId[chapterConceptId] = count;
  });

  return {
    getMetricRow,
    metricsByKey,
    materializeAllMetrics,
    metricAxes: {
      task_mode: TASK_MODES,
      context: CONTEXTS,
      age_lens: AGE_LENSES,
      sex_lens: SEX_LENSES,
      ethnicity_lens: ETHNICITY_LENSES,
      model_version: MODEL_VERSION_OPTIONS
    },
    comboCount: combos.length,
    inScopeCountByChapterId,
    rareIslandCount: rareIslandSet.size,
    cacheSize: () => metricCache.size,
    chapterConcepts,
    blockConcepts,
    categoryConcepts,
    blockConceptIdsByChapterId
  };
}

function summarizeDataset({ categoryConcepts, getMetricRow }) {
  const combo = { ...DEFAULT_TILE_VIEW };
  const totals = {
    perf: 0,
    certainty: 0,
    evidence: 0,
    overall: 0
  };

  categoryConcepts.forEach((concept) => {
    const row = getMetricRow(concept.concept_id, combo);
    const ciWidth = clamp(row.ci_high - row.ci_low, 0, 1);
    const certainty = clamp(1 - ciWidth, 0, 1);
    const evidence = EVIDENCE_GRADE_SCORES[row.evidence_grade] ?? 0.25;
    const intendedUse =
      row.intended_use_level === 'full' ? 1 : row.intended_use_level === 'large' ? 0.6 : 0;
    const overall = clamp(0.5 * row.perf + 0.35 * evidence + 0.15 * intendedUse, 0, 1);

    totals.perf += row.perf;
    totals.certainty += certainty;
    totals.evidence += evidence;
    totals.overall += overall;
  });

  const count = Math.max(1, categoryConcepts.length);
  return {
    conditionCount: categoryConcepts.length,
    averages: {
      perf: round(totals.perf / count),
      certainty: round(totals.certainty / count),
      evidence: round(totals.evidence / count),
      overall: round(totals.overall / count)
    }
  };
}

function assertHierarchyIntegrity({
  concepts,
  chapterConcepts,
  blockConcepts,
  categoryConcepts,
  highDepthCategoryConcepts,
  conceptById
}) {
  if (!concepts.length) {
    throw new Error('No concepts were generated.');
  }

  if (chapterConcepts.length !== ICD11_HIERARCHY_META.chapterCount) {
    throw new Error(
      `Chapter count mismatch: expected ${ICD11_HIERARCHY_META.chapterCount}, found ${chapterConcepts.length}`
    );
  }

  if (blockConcepts.length !== ICD11_HIERARCHY_META.blockCount) {
    throw new Error(`Block count mismatch: expected ${ICD11_HIERARCHY_META.blockCount}, found ${blockConcepts.length}`);
  }

  if (categoryConcepts.length !== ICD11_HIERARCHY_META.categoryCount) {
    throw new Error(
      `Category count mismatch: expected ${ICD11_HIERARCHY_META.categoryCount}, found ${categoryConcepts.length}`
    );
  }

  if (conceptById.size !== concepts.length) {
    throw new Error('Concept ID uniqueness check failed.');
  }

  concepts.forEach((concept) => {
    if (concept.parent_id == null) {
      if (concept.level !== 0) {
        throw new Error(`Only level 0 concepts may have null parent_id: ${concept.concept_id}`);
      }
      return;
    }

    const parent = conceptById.get(concept.parent_id);
    if (!parent) {
      throw new Error(`Missing parent concept for ${concept.concept_id}`);
    }
    if (parent.level !== concept.level - 1) {
      throw new Error(
        `Invalid hierarchy level for ${concept.concept_id}: parent level ${parent.level}, child level ${concept.level}`
      );
    }
  });

  if (highDepthCategoryConcepts.some((concept) => (concept.depth_in_kind ?? 1) <= 1)) {
    throw new Error('High-depth category concepts must have depth_in_kind > 1.');
  }
}

function assertMetricsIntegrity({
  concepts,
  chapterConcepts,
  blockConcepts,
  categoryConcepts,
  highDepthCategoryConcepts,
  metricAxes,
  getMetricRow
}) {
  const probeCombos = [];
  probeCombos.push({
    task_mode: metricAxes.task_mode[0],
    context: metricAxes.context[0],
    age_lens: metricAxes.age_lens[0],
    sex_lens: metricAxes.sex_lens[0],
    ethnicity_lens: metricAxes.ethnicity_lens[0],
    model_version: metricAxes.model_version[0]
  });
  probeCombos.push({
    task_mode: metricAxes.task_mode[metricAxes.task_mode.length - 1],
    context: metricAxes.context[0],
    age_lens: metricAxes.age_lens[metricAxes.age_lens.length - 1],
    sex_lens: metricAxes.sex_lens[metricAxes.sex_lens.length - 1],
    ethnicity_lens: metricAxes.ethnicity_lens[metricAxes.ethnicity_lens.length - 1],
    model_version: metricAxes.model_version[metricAxes.model_version.length - 1]
  });

  const sampleConcepts = [
    ...chapterConcepts,
    ...blockConcepts.slice(0, Math.min(40, blockConcepts.length)),
    ...categoryConcepts.slice(0, Math.min(160, categoryConcepts.length)),
    ...highDepthCategoryConcepts.slice(0, Math.min(120, highDepthCategoryConcepts.length))
  ];

  sampleConcepts.forEach((concept) => {
    probeCombos.forEach((combo) => {
      const row = getMetricRow(concept.concept_id, combo);
      if (!row) {
        throw new Error(`Missing metric row for concept ${concept.concept_id}`);
      }

      if (row.perf < 0 || row.perf > 1) {
        throw new Error(`Perf out of bounds for concept ${concept.concept_id}`);
      }
      if (row.ci_low < 0 || row.ci_low > 1 || row.ci_high < 0 || row.ci_high > 1) {
        throw new Error(`CI bounds out of range for concept ${concept.concept_id}`);
      }
      if (row.ci_low > row.ci_high) {
        throw new Error(`CI ordering invalid for concept ${concept.concept_id}`);
      }
      if (row.ci_low > row.perf || row.ci_high < row.perf) {
        throw new Error(`CI does not contain perf for concept ${concept.concept_id}`);
      }
      if (!Number.isInteger(row.n_samples) || row.n_samples <= 0) {
        throw new Error(`Invalid n_samples for concept ${concept.concept_id}`);
      }
      if (!Number.isInteger(row.n_sites) || row.n_sites <= 0) {
        throw new Error(`Invalid n_sites for concept ${concept.concept_id}`);
      }
      if (!Object.prototype.hasOwnProperty.call(EVIDENCE_GRADE_SCORES, row.evidence_grade)) {
        throw new Error(`Invalid evidence_grade for concept ${concept.concept_id}`);
      }
      const validationType = normalizeValidationType(row.validation_type || row.validation_level);
      if (!validationType || !Object.prototype.hasOwnProperty.call(VALIDATION_TYPE_SCORES, validationType)) {
        throw new Error(`Validation type missing or invalid for concept ${concept.concept_id}`);
      }
      if (!Number.isInteger(row.n_studies) || row.n_studies <= 0) {
        throw new Error(`Invalid n_studies for concept ${concept.concept_id}`);
      }
      if (!Number.isInteger(row.peer_reviewed_studies) || row.peer_reviewed_studies < 0) {
        throw new Error(`Invalid peer_reviewed_studies for concept ${concept.concept_id}`);
      }
      if (row.peer_reviewed_studies > row.n_studies) {
        throw new Error(`peer_reviewed_studies cannot exceed n_studies for concept ${concept.concept_id}`);
      }
      if (!Array.isArray(row.warnings)) {
        throw new Error(`Warnings must be an array for concept ${concept.concept_id}`);
      }
      if (typeof row.in_intended_use !== 'boolean') {
        throw new Error(`in_intended_use must be boolean for concept ${concept.concept_id}`);
      }
      if (!Number.isFinite(row.intended_use_coverage) || row.intended_use_coverage < 0 || row.intended_use_coverage > 1) {
        throw new Error(`intended_use_coverage must be a 0-1 number for concept ${concept.concept_id}`);
      }
      if (!INTENDED_USE_LEVELS.includes(row.intended_use_level)) {
        throw new Error(`intended_use_level must be a known level for concept ${concept.concept_id}`);
      }
    });
  });

  const probeCombo = probeCombos[0];

  chapterConcepts.forEach((chapterConcept) => {
    const chapterRow = getMetricRow(chapterConcept.concept_id, probeCombo);
    if (!chapterRow) {
      throw new Error(`Missing chapter metric row for ${chapterConcept.concept_id}`);
    }
    if (
      !Number.isFinite(chapterRow.intended_use_coverage) ||
      chapterRow.intended_use_coverage < 0 ||
      chapterRow.intended_use_coverage > 1
    ) {
      throw new Error(`Chapter intended_use_coverage out of bounds for ${chapterConcept.concept_id}`);
    }
  });

  if (
    concepts.length !==
    chapterConcepts.length + blockConcepts.length + categoryConcepts.length + highDepthCategoryConcepts.length
  ) {
    throw new Error('Concept level counts do not add up.');
  }
}

function buildDatasetMeta({
  seed,
  concepts,
  chapterConcepts,
  blockConcepts,
  categoryConcepts,
  highDepthCategoryConcepts,
  metricComboCount,
  inScopeCountByChapterId,
  rareIslandCount
}) {
  const chapterLabelsById = new Map(chapterConcepts.map((chapter) => [chapter.concept_id, chapter.pt]));

  const groupInScopeCounts = {};
  Object.entries(inScopeCountByChapterId).forEach(([chapterId, count]) => {
    const label = chapterLabelsById.get(chapterId) || chapterId;
    groupInScopeCounts[label] = count;
  });

  return {
    seed,
    ontology: 'ICD-11 MMS',
    ontologyRelease: ICD11_HIERARCHY_META.releaseLabel,
    ontologySourceFile: ICD11_HIERARCHY_META.sourceFile,
    chapterCodes: ICD11_HIERARCHY_META.chapterNos,
    conceptCount: concepts.length,
    chapterCount: chapterConcepts.length,
    blockCount: blockConcepts.length,
    groupCount: blockConcepts.length,
    subgroupCount: blockConcepts.length,
    categoryCount: categoryConcepts.length,
    highDepthCategoryCount: highDepthCategoryConcepts.length,
    conditionCount: categoryConcepts.length,
    prevalenceDatasetId: PREVALENCE_BY_CODE_DATASET.dataset_id,
    metricComboCount,
    groupInScopeCounts,
    subgroupInScopeCounts: groupInScopeCounts,
    rareIslandCount,
    generatedAt: new Date().toISOString()
  };
}

export default function generateSynthDataset(options = {}) {
  const seed = Number.isInteger(options.seed) ? options.seed : 20260302;

  const {
    concepts,
    conceptById,
    chapterConcepts,
    blockConcepts,
    categoryConcepts,
    highDepthCategoryConcepts,
    chapterConceptIds,
    blockConceptIdsByChapterId,
    conditionConceptIdsByBlockId,
    conditionConceptIdsByChapterId
  } = buildConcepts(seed);

  assertPrevalenceCoverage(concepts);

  assertHierarchyIntegrity({
    concepts,
    chapterConcepts,
    blockConcepts,
    categoryConcepts,
    highDepthCategoryConcepts,
    conceptById
  });

  const metricsEngine = createMetricsEngine({
    seed,
    conceptById,
    chapterConceptIds,
    blockConceptIdsByChapterId,
    conditionConceptIdsByBlockId,
    conditionConceptIdsByChapterId,
    chapterConcepts,
    blockConcepts,
    categoryConcepts
  });

  assertMetricsIntegrity({
    concepts,
    chapterConcepts,
    blockConcepts,
    categoryConcepts,
    highDepthCategoryConcepts,
    metricAxes: metricsEngine.metricAxes,
    getMetricRow: metricsEngine.getMetricRow
  });

  const metricsSummary = summarizeDataset({
    categoryConcepts,
    getMetricRow: metricsEngine.getMetricRow
  });

  const dataset = {
    meta: buildDatasetMeta({
      seed,
      concepts,
      chapterConcepts,
      blockConcepts,
      categoryConcepts,
      highDepthCategoryConcepts,
      metricComboCount: metricsEngine.comboCount,
      inScopeCountByChapterId: metricsEngine.inScopeCountByChapterId,
      rareIslandCount: metricsEngine.rareIslandCount
    }),
    concepts,
    tiles: [],
    metricAxes: metricsEngine.metricAxes,
    metricsByKey: metricsEngine.metricsByKey,
    getMetricRow: metricsEngine.getMetricRow,
    metrics: metricsSummary
  };

  Object.defineProperty(dataset, '__materializeMetrics', {
    value: () => metricsEngine.materializeAllMetrics(concepts),
    enumerable: false
  });

  return dataset;
}

export function exportSynthJson(dataset, spacing = 2) {
  const payload = {
    meta: dataset.meta,
    concepts: dataset.concepts,
    tiles: dataset.tiles,
    metricAxes: dataset.metricAxes,
    metricsByKey:
      typeof dataset.__materializeMetrics === 'function'
        ? dataset.__materializeMetrics()
        : dataset.metricsByKey || {},
    metrics: dataset.metrics
  };

  return JSON.stringify(payload, null, spacing);
}

export function downloadSynthJson(dataset, filename = 'atlas-mvp-js-icd11-synth.json') {
  const json = exportSynthJson(dataset);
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
