import { DEFAULT_MODEL_VERSION, MODEL_REGISTRY } from './modelRegistry.js';
import { PREVALENCE_DATASET } from './prevalenceDataset.js';
import { PREVALENCE_BY_CODE_DATASET } from './prevalenceByCode.js';
import {
  PREVALENCE_TIERS,
  normalizePrevalenceTier
} from '../prevalenceTiers.js';

function isFiniteNumber(value) {
  return Number.isFinite(value);
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

export function validateModelRegistryConfig({
  modelRegistry = MODEL_REGISTRY,
  defaultModelVersion = DEFAULT_MODEL_VERSION
} = {}) {
  assert(Array.isArray(modelRegistry), 'MODEL_REGISTRY must be an array.');
  assert(modelRegistry.length > 0, 'MODEL_REGISTRY must include at least one model.');

  const seen = new Set();
  modelRegistry.forEach((model, index) => {
    const id = String(model?.model_version || '').trim();
    assert(id.length > 0, `MODEL_REGISTRY[${index}] is missing model_version.`);
    assert(!seen.has(id), `MODEL_REGISTRY has duplicate model_version "${id}".`);
    seen.add(id);

    assert(typeof model?.display_name === 'string' && model.display_name.trim().length > 0, `MODEL_REGISTRY[${index}] is missing display_name.`);
    assert(typeof model?.status === 'string' && model.status.trim().length > 0, `MODEL_REGISTRY[${index}] is missing status.`);
    const useCases = Array.isArray(model?.use_cases)
      ? model.use_cases.map((item) => String(item || '').trim()).filter(Boolean)
      : [];
    assert(useCases.length > 0, `MODEL_REGISTRY[${index}] must define use_cases.`);
    const uniqueUseCases = new Set(useCases);
    assert(uniqueUseCases.size === useCases.length, `MODEL_REGISTRY[${index}] has duplicate use_cases.`);
    const defaultUseCase = String(model?.default_use_case || '').trim();
    if (defaultUseCase.length > 0) {
      assert(uniqueUseCases.has(defaultUseCase), `MODEL_REGISTRY[${index}] default_use_case must be present in use_cases.`);
    }
    assert(model && typeof model === 'object', `MODEL_REGISTRY[${index}] must be an object.`);
    assert(model.effects && typeof model.effects === 'object', `MODEL_REGISTRY[${index}] is missing effects.`);
    assert(isFiniteNumber(model.effects.perf), `MODEL_REGISTRY[${index}] effects.perf must be a finite number.`);
    assert(isFiniteNumber(model.effects.evidence), `MODEL_REGISTRY[${index}] effects.evidence must be a finite number.`);
    assert(isFiniteNumber(model.effects.ci), `MODEL_REGISTRY[${index}] effects.ci must be a finite number.`);
  });

  assert(seen.has(defaultModelVersion), `DEFAULT_MODEL_VERSION "${defaultModelVersion}" is not present in MODEL_REGISTRY.`);

  return {
    modelCount: modelRegistry.length,
    defaultModelVersion
  };
}

export function validatePrevalenceDatasetConfig(dataset = PREVALENCE_DATASET) {
  assert(dataset && typeof dataset === 'object', 'PREVALENCE_DATASET must be an object.');
  assert(typeof dataset.dataset_id === 'string' && dataset.dataset_id.trim().length > 0, 'PREVALENCE_DATASET.dataset_id is required.');

  const minScore = Number(dataset.min_score);
  const maxScore = Number(dataset.max_score);
  assert(isFiniteNumber(minScore), 'PREVALENCE_DATASET.min_score must be a finite number.');
  assert(isFiniteNumber(maxScore), 'PREVALENCE_DATASET.max_score must be a finite number.');
  assert(minScore < maxScore, 'PREVALENCE_DATASET.min_score must be less than max_score.');

  assert(isFiniteNumber(Number(dataset.noise_amplitude)), 'PREVALENCE_DATASET.noise_amplitude must be a finite number.');
  assert(isFiniteNumber(Number(dataset.unspecified_adjustment)), 'PREVALENCE_DATASET.unspecified_adjustment must be a finite number.');
  assert(
    isFiniteNumber(Number(dataset.ungrouped_categories_adjustment)),
    'PREVALENCE_DATASET.ungrouped_categories_adjustment must be a finite number.'
  );

  const chapterBase = dataset.chapter_base_by_no;
  assert(chapterBase && typeof chapterBase === 'object', 'PREVALENCE_DATASET.chapter_base_by_no must be an object.');
  Object.entries(chapterBase).forEach(([chapterNo, value]) => {
    assert(String(chapterNo).trim().length > 0, 'PREVALENCE_DATASET.chapter_base_by_no contains an empty chapter code.');
    assert(isFiniteNumber(Number(value)), `PREVALENCE_DATASET.chapter_base_by_no["${chapterNo}"] must be a finite number.`);
  });

  const validateRules = (rules, label) => {
    assert(Array.isArray(rules), `PREVALENCE_DATASET.${label} must be an array.`);
    rules.forEach((rule, index) => {
      const patternText = String(rule?.pattern || '').trim();
      assert(patternText.length > 0, `PREVALENCE_DATASET.${label}[${index}] is missing pattern.`);
      try {
        // Validate regular expression syntax for downstream compilation.
        new RegExp(patternText, 'i');
      } catch (error) {
        throw new Error(`PREVALENCE_DATASET.${label}[${index}] has invalid regex pattern "${patternText}": ${error.message}`);
      }
      assert(
        isFiniteNumber(Number(rule?.adjustment)),
        `PREVALENCE_DATASET.${label}[${index}] adjustment must be a finite number.`
      );
    });
  };

  validateRules(dataset.common_title_rules, 'common_title_rules');
  validateRules(dataset.rare_title_rules, 'rare_title_rules');

  const overrides = dataset.condition_overrides_by_id || {};
  assert(overrides && typeof overrides === 'object' && !Array.isArray(overrides), 'PREVALENCE_DATASET.condition_overrides_by_id must be an object.');
  Object.entries(overrides).forEach(([conditionId, value]) => {
    assert(String(conditionId).trim().length > 0, 'PREVALENCE_DATASET.condition_overrides_by_id contains an empty condition id.');
    assert(
      isFiniteNumber(Number(value)),
      `PREVALENCE_DATASET.condition_overrides_by_id["${conditionId}"] must be a finite number.`
    );
  });

  return {
    datasetId: dataset.dataset_id,
    chapterBaseCount: Object.keys(chapterBase).length,
    commonRuleCount: dataset.common_title_rules.length,
    rareRuleCount: dataset.rare_title_rules.length,
    overrideCount: Object.keys(overrides).length
  };
}

export function validatePrevalenceByCodeDataset(dataset = PREVALENCE_BY_CODE_DATASET) {
  assert(dataset && typeof dataset === 'object', 'PREVALENCE_BY_CODE_DATASET must be an object.');
  assert(typeof dataset.dataset_id === 'string' && dataset.dataset_id.trim().length > 0, 'PREVALENCE_BY_CODE_DATASET.dataset_id is required.');

  const minScore = Number(dataset.min_score);
  const maxScore = Number(dataset.max_score);
  const hasScoreBounds = dataset.min_score != null || dataset.max_score != null;
  if (hasScoreBounds) {
    assert(isFiniteNumber(minScore), 'PREVALENCE_BY_CODE_DATASET.min_score must be a finite number when present.');
    assert(isFiniteNumber(maxScore), 'PREVALENCE_BY_CODE_DATASET.max_score must be a finite number when present.');
    assert(minScore < maxScore, 'PREVALENCE_BY_CODE_DATASET.min_score must be less than max_score.');
  }

  const scoresByCode = dataset.scores_by_code;
  assert(scoresByCode && typeof scoresByCode === 'object' && !Array.isArray(scoresByCode), 'PREVALENCE_BY_CODE_DATASET.scores_by_code must be an object map.');

  const codes = Object.keys(scoresByCode);
  assert(codes.length > 0, 'PREVALENCE_BY_CODE_DATASET.scores_by_code must not be empty.');
  if (dataset.code_count != null) {
    assert(Number(dataset.code_count) === codes.length, 'PREVALENCE_BY_CODE_DATASET.code_count does not match scores_by_code size.');
  }

  let tierValueCount = 0;
  codes.forEach((code) => {
    assert(String(code).trim().length > 0, 'PREVALENCE_BY_CODE_DATASET contains an empty code key.');
    const rawValue = scoresByCode[code];
    const tier = normalizePrevalenceTier(rawValue);
    assert(
      tier,
      `Prevalence for code "${code}" must be one of ${PREVALENCE_TIERS.join(', ')}.`
    );
    tierValueCount += 1;
  });

  return {
    datasetId: dataset.dataset_id,
    codeCount: codes.length,
    tierValueCount,
    minScore: hasScoreBounds ? minScore : null,
    maxScore: hasScoreBounds ? maxScore : null
  };
}

export function validateDataConfig() {
  const modelSummary = validateModelRegistryConfig();
  const prevalenceSummary = validatePrevalenceDatasetConfig();
  const prevalenceByCodeSummary = validatePrevalenceByCodeDataset();

  return {
    model: modelSummary,
    prevalence: prevalenceSummary,
    prevalenceByCode: prevalenceByCodeSummary
  };
}
