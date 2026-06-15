export const METRIC_ROW_FORMAT = [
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

const REQUIRED_COMBO_KEYS = [
  'task_mode',
  'context',
  'age_lens',
  'sex_lens',
  'ethnicity_lens'
];

const NULLABLE_NUMBER_FIELDS = new Set([
  'perf',
  'ci_low',
  'ci_high',
  'n_samples',
  'n_sites',
  'n_studies',
  'peer_reviewed_studies',
  'intended_use_coverage'
]);

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function isObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNumberOrNull(value) {
  return value == null || Number.isFinite(value);
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function assertNoDuplicates(values, label) {
  const seen = new Set();
  values.forEach((value) => {
    assert(!seen.has(value), `${label} contains duplicate "${value}".`);
    seen.add(value);
  });
}

function canonicalConditionSetKey(conditionIds) {
  return Array.from(new Set((conditionIds || []).filter(Boolean).map(String)))
    .sort((a, b) => a.localeCompare(b))
    .join('+');
}

export function normalizeRuntimeMetricsPath(metricsFile) {
  const normalized = String(metricsFile || '').trim().replaceAll('\\', '/');
  assert(normalized.length > 0, 'Runtime metrics_file must not be empty.');
  assert(!normalized.startsWith('/'), `Runtime metrics_file "${normalized}" must be relative.`);
  assert(!normalized.includes('..'), `Runtime metrics_file "${normalized}" must not contain path traversal.`);
  assert(
    normalized.startsWith('data/tables/models/'),
    `Runtime metrics_file "${normalized}" must live under data/tables/models/.`
  );
  assert(
    normalized.endsWith('.metrics.json'),
    `Runtime metrics_file "${normalized}" must end with .metrics.json.`
  );
  return normalized;
}

export function validateAtlasBaseTable(atlasBase) {
  assert(isObject(atlasBase), 'Runtime atlas-base.json must be an object.');
  assert(Array.isArray(atlasBase.concepts), 'Runtime atlas-base.json concepts must be an array.');
  assert(atlasBase.concepts.length > 0, 'Runtime atlas-base.json concepts must not be empty.');
  assert(
    Array.isArray(atlasBase.top_level_condition_ids),
    'Runtime atlas-base.json top_level_condition_ids must be an array.'
  );
  assert(
    Array.isArray(atlasBase.combo_definitions),
    'Runtime atlas-base.json combo_definitions must be an array.'
  );
  assert(isObject(atlasBase.metric_axes), 'Runtime atlas-base.json metric_axes must be an object.');

  const conceptIds = [];
  let chapterCount = 0;
  let blockCount = 0;
  let conditionCount = 0;
  atlasBase.concepts.forEach((concept, index) => {
    assert(isObject(concept), `Runtime atlas concept ${index} must be an object.`);
    assert(nonEmptyString(concept.concept_id), `Runtime atlas concept ${index} is missing concept_id.`);
    assert([0, 1, 2].includes(concept.level), `Runtime atlas concept "${concept.concept_id}" has invalid level.`);
    assert(nonEmptyString(concept.pt), `Runtime atlas concept "${concept.concept_id}" is missing pt.`);
    conceptIds.push(concept.concept_id);
    if (concept.level === 0) {
      chapterCount += 1;
    } else if (concept.level === 1) {
      blockCount += 1;
    } else if (concept.level === 2) {
      conditionCount += 1;
    }
  });
  assertNoDuplicates(conceptIds, 'Runtime atlas concept_id');

  const conceptIdSet = new Set(conceptIds);
  atlasBase.concepts.forEach((concept) => {
    if (concept.parent_id != null) {
      assert(
        conceptIdSet.has(concept.parent_id),
        `Runtime atlas concept "${concept.concept_id}" references missing parent "${concept.parent_id}".`
      );
    }
  });

  assertNoDuplicates(atlasBase.top_level_condition_ids, 'Runtime atlas top_level_condition_ids');
  atlasBase.top_level_condition_ids.forEach((conditionId) => {
    assert(
      conceptIdSet.has(conditionId),
      `Runtime atlas top_level_condition_id "${conditionId}" is not present in concepts.`
    );
  });

  atlasBase.combo_definitions.forEach((combo, index) => {
    validateComboDefinition(combo, `Runtime atlas combo_definitions[${index}]`);
  });

  return {
    conceptCount: atlasBase.concepts.length,
    chapterCount,
    blockCount,
    conditionCount,
    topLevelConditionCount: atlasBase.top_level_condition_ids.length,
    comboCount: atlasBase.combo_definitions.length
  };
}

export function validateRuntimeModelRegistry(registry) {
  assert(isObject(registry), 'Runtime model-registry.json must be an object.');
  assert(Array.isArray(registry.models), 'Runtime model-registry.json models must be an array.');
  assert(registry.models.length > 0, 'Runtime model-registry.json models must not be empty.');

  const modelVersions = [];
  const variantKeys = [];
  const variants = [];
  registry.models.forEach((model, modelIndex) => {
    assert(isObject(model), `Runtime model registry model ${modelIndex} must be an object.`);
    assert(nonEmptyString(model.model_version), `Runtime model registry model ${modelIndex} is missing model_version.`);
    assert(nonEmptyString(model.display_name), `Runtime model registry model "${model.model_version}" is missing display_name.`);
    assert(nonEmptyString(model.status), `Runtime model registry model "${model.model_version}" is missing status.`);
    assert(
      Array.isArray(model.use_case_variants) && model.use_case_variants.length > 0,
      `Runtime model registry model "${model.model_version}" must define use_case_variants.`
    );
    modelVersions.push(model.model_version);

    const modelUseCases = [];
    model.use_case_variants.forEach((variant, variantIndex) => {
      assert(
        isObject(variant),
        `Runtime model registry variant ${model.model_version}[${variantIndex}] must be an object.`
      );
      assert(
        nonEmptyString(variant.use_case),
        `Runtime model registry variant ${model.model_version}[${variantIndex}] is missing use_case.`
      );
      const metricsFile = normalizeRuntimeMetricsPath(variant.metrics_file);
      const multimorbidityMetricsFile = variant.multimorbidity_metrics_file == null ||
        String(variant.multimorbidity_metrics_file).trim().length === 0
        ? null
        : normalizeRuntimeMetricsPath(variant.multimorbidity_metrics_file);
      const variantKey = `${model.model_version}::${variant.use_case}`;
      variantKeys.push(variantKey);
      modelUseCases.push(variant.use_case);
      variants.push({
        model_version: model.model_version,
        use_case: variant.use_case,
        metrics_file: metricsFile,
        multimorbidity_metrics_file: multimorbidityMetricsFile
      });
    });

    assertNoDuplicates(modelUseCases, `Runtime model registry use cases for "${model.model_version}"`);
    if (model.default_use_case != null && String(model.default_use_case).trim().length > 0) {
      assert(
        modelUseCases.includes(model.default_use_case),
        `Runtime model registry default_use_case "${model.default_use_case}" is not a variant for "${model.model_version}".`
      );
    }
  });

  assertNoDuplicates(modelVersions, 'Runtime model registry model_version');
  assertNoDuplicates(variantKeys, 'Runtime model registry model/use_case variants');

  if (registry.default_model_version != null && String(registry.default_model_version).trim().length > 0) {
    assert(
      modelVersions.includes(registry.default_model_version),
      `Runtime model registry default_model_version "${registry.default_model_version}" is not present in models.`
    );
  }

  return {
    modelCount: registry.models.length,
    variantCount: variants.length,
    defaultModelVersion: registry.default_model_version || null,
    variants
  };
}

export function validateMetricPayload(payload, {
  expectedModelVersion,
  expectedUseCase,
  metricsFile,
  topLevelConditionIds = null
} = {}) {
  const label = metricsFile || `${expectedModelVersion || 'unknown model'} ${expectedUseCase || 'unknown use case'}`;
  assert(isObject(payload), `Runtime metrics payload ${label} must be an object.`);
  assert(nonEmptyString(payload.model_version), `Runtime metrics payload ${label} is missing model_version.`);
  assert(nonEmptyString(payload.use_case), `Runtime metrics payload ${label} is missing use_case.`);
  if (expectedModelVersion != null) {
    assert(
      payload.model_version === expectedModelVersion,
      `Runtime metrics payload ${label} model_version "${payload.model_version}" does not match registry "${expectedModelVersion}".`
    );
  }
  if (expectedUseCase != null) {
    assert(
      payload.use_case === expectedUseCase,
      `Runtime metrics payload ${label} use_case "${payload.use_case}" does not match registry "${expectedUseCase}".`
    );
  }

  assert(
    Array.isArray(payload.row_format),
    `Runtime metrics payload ${label} row_format must be an array.`
  );
  assert(
    payload.row_format.length === METRIC_ROW_FORMAT.length &&
      payload.row_format.every((field, index) => field === METRIC_ROW_FORMAT[index]),
    `Runtime metrics payload ${label} row_format does not match the expected metric tuple contract.`
  );

  assert(Array.isArray(payload.combo_definitions), `Runtime metrics payload ${label} combo_definitions must be an array.`);
  assert(payload.combo_definitions.length > 0, `Runtime metrics payload ${label} combo_definitions must not be empty.`);
  if (payload.combo_count != null) {
    assert(
      Number(payload.combo_count) === payload.combo_definitions.length,
      `Runtime metrics payload ${label} combo_count does not match combo_definitions length.`
    );
  }
  payload.combo_definitions.forEach((combo, index) => {
    validateComboDefinition(combo, `Runtime metrics payload ${label} combo_definitions[${index}]`);
  });

  assert(isObject(payload.rows_by_condition_id), `Runtime metrics payload ${label} rows_by_condition_id must be an object.`);
  const conditionIds = Object.keys(payload.rows_by_condition_id);
  assert(conditionIds.length > 0, `Runtime metrics payload ${label} rows_by_condition_id must not be empty.`);
  const allowedConditionIds = topLevelConditionIds instanceof Set ? topLevelConditionIds : null;
  conditionIds.forEach((conditionId) => {
    assert(nonEmptyString(conditionId), `Runtime metrics payload ${label} contains an empty condition id.`);
    if (allowedConditionIds) {
      assert(
        allowedConditionIds.has(conditionId),
        `Runtime metrics payload ${label} references condition "${conditionId}" outside top_level_condition_ids.`
      );
    }
    const rows = payload.rows_by_condition_id[conditionId];
    assert(Array.isArray(rows), `Runtime metrics payload ${label} condition "${conditionId}" rows must be an array.`);
    assert(
      rows.length === payload.combo_definitions.length,
      `Runtime metrics payload ${label} condition "${conditionId}" row count does not match combo_definitions length.`
    );
    rows.forEach((tuple, rowIndex) => {
      validateMetricTuple(tuple, payload.row_format, `Runtime metrics payload ${label} condition "${conditionId}" row ${rowIndex}`);
    });
  });

  return {
    modelVersion: payload.model_version,
    useCase: payload.use_case,
    comboCount: payload.combo_definitions.length,
    conditionCount: conditionIds.length,
    rowCount: conditionIds.length * payload.combo_definitions.length
  };
}

export function validateMultimorbidityMetricPayload(payload, {
  expectedModelVersion,
  expectedUseCase,
  metricsFile,
  topLevelConditionIds = null
} = {}) {
  const label = metricsFile || `${expectedModelVersion || 'unknown model'} ${expectedUseCase || 'unknown use case'} multimorbidity`;
  assert(isObject(payload), `Runtime multimorbidity payload ${label} must be an object.`);
  assert(nonEmptyString(payload.model_version), `Runtime multimorbidity payload ${label} is missing model_version.`);
  assert(nonEmptyString(payload.use_case), `Runtime multimorbidity payload ${label} is missing use_case.`);
  if (expectedModelVersion != null) {
    assert(
      payload.model_version === expectedModelVersion,
      `Runtime multimorbidity payload ${label} model_version "${payload.model_version}" does not match registry "${expectedModelVersion}".`
    );
  }
  if (expectedUseCase != null) {
    assert(
      payload.use_case === expectedUseCase,
      `Runtime multimorbidity payload ${label} use_case "${payload.use_case}" does not match registry "${expectedUseCase}".`
    );
  }

  assert(Array.isArray(payload.row_format), `Runtime multimorbidity payload ${label} row_format must be an array.`);
  assert(
    payload.row_format.length === METRIC_ROW_FORMAT.length &&
      payload.row_format.every((field, index) => field === METRIC_ROW_FORMAT[index]),
    `Runtime multimorbidity payload ${label} row_format does not match the expected metric tuple contract.`
  );

  assert(Array.isArray(payload.combo_definitions), `Runtime multimorbidity payload ${label} combo_definitions must be an array.`);
  assert(payload.combo_definitions.length > 0, `Runtime multimorbidity payload ${label} combo_definitions must not be empty.`);
  if (payload.combo_count != null) {
    assert(
      Number(payload.combo_count) === payload.combo_definitions.length,
      `Runtime multimorbidity payload ${label} combo_count does not match combo_definitions length.`
    );
  }
  payload.combo_definitions.forEach((combo, index) => {
    validateComboDefinition(combo, `Runtime multimorbidity payload ${label} combo_definitions[${index}]`);
  });

  assert(Array.isArray(payload.combinations), `Runtime multimorbidity payload ${label} combinations must be an array.`);
  assert(payload.combinations.length > 0, `Runtime multimorbidity payload ${label} combinations must not be empty.`);
  const allowedConditionIds = topLevelConditionIds instanceof Set ? topLevelConditionIds : null;
  const combinationKeys = [];
  payload.combinations.forEach((combination, combinationIndex) => {
    assert(isObject(combination), `Runtime multimorbidity payload ${label} combination ${combinationIndex} must be an object.`);
    assert(
      Array.isArray(combination.condition_ids) && combination.condition_ids.length >= 2,
      `Runtime multimorbidity payload ${label} combination ${combinationIndex} must define at least two condition_ids.`
    );
    const conditionIds = combination.condition_ids.map((conditionId, conditionIndex) => {
      assert(
        nonEmptyString(conditionId),
        `Runtime multimorbidity payload ${label} combination ${combinationIndex} condition_ids[${conditionIndex}] must be non-empty.`
      );
      if (allowedConditionIds) {
        assert(
          allowedConditionIds.has(conditionId),
          `Runtime multimorbidity payload ${label} combination ${combinationIndex} references unknown condition "${conditionId}".`
        );
      }
      return conditionId;
    });
    assertNoDuplicates(conditionIds, `Runtime multimorbidity payload ${label} combination ${combinationIndex} condition_ids`);
    combinationKeys.push(canonicalConditionSetKey(conditionIds));

    assert(
      Array.isArray(combination.rows),
      `Runtime multimorbidity payload ${label} combination ${combinationIndex} rows must be an array.`
    );
    assert(
      combination.rows.length === payload.combo_definitions.length,
      `Runtime multimorbidity payload ${label} combination ${combinationIndex} row count does not match combo_definitions length.`
    );
    combination.rows.forEach((tuple, rowIndex) => {
      validateMetricTuple(
        tuple,
        payload.row_format,
        `Runtime multimorbidity payload ${label} combination ${combinationIndex} row ${rowIndex}`
      );
    });
  });
  assertNoDuplicates(combinationKeys, `Runtime multimorbidity payload ${label} canonical combination`);

  return {
    modelVersion: payload.model_version,
    useCase: payload.use_case,
    comboCount: payload.combo_definitions.length,
    combinationCount: payload.combinations.length,
    rowCount: payload.combinations.length * payload.combo_definitions.length
  };
}

export function validateRuntimeTables({
  atlasBase,
  modelRegistry,
  metricsByFile,
  multimorbidityMetricsByFile = new Map()
}) {
  const atlas = validateAtlasBaseTable(atlasBase);
  const registry = validateRuntimeModelRegistry(modelRegistry);
  assert(metricsByFile instanceof Map || isObject(metricsByFile), 'Runtime metricsByFile must be a Map or object.');

  const readMetricPayload = (metricsFile) =>
    metricsByFile instanceof Map ? metricsByFile.get(metricsFile) : metricsByFile[metricsFile];
  const readMultimorbidityMetricPayload = (metricsFile) =>
    multimorbidityMetricsByFile instanceof Map
      ? multimorbidityMetricsByFile.get(metricsFile)
      : multimorbidityMetricsByFile[metricsFile];
  const topLevelConditionIds = new Set(atlasBase.top_level_condition_ids || []);
  const metrics = registry.variants.map((variant) => {
    const payload = readMetricPayload(variant.metrics_file);
    assert(payload, `Runtime model registry references missing metrics file "${variant.metrics_file}".`);
    return validateMetricPayload(payload, {
      expectedModelVersion: variant.model_version,
      expectedUseCase: variant.use_case,
      metricsFile: variant.metrics_file,
      topLevelConditionIds
    });
  });
  const multimorbidityMetrics = registry.variants
    .filter((variant) => variant.multimorbidity_metrics_file)
    .map((variant) => {
      const payload = readMultimorbidityMetricPayload(variant.multimorbidity_metrics_file);
      assert(
        payload,
        `Runtime model registry references missing multimorbidity metrics file "${variant.multimorbidity_metrics_file}".`
      );
      return validateMultimorbidityMetricPayload(payload, {
        expectedModelVersion: variant.model_version,
        expectedUseCase: variant.use_case,
        metricsFile: variant.multimorbidity_metrics_file,
        topLevelConditionIds
      });
    });

  return {
    atlas,
    registry: {
      modelCount: registry.modelCount,
      variantCount: registry.variantCount,
      defaultModelVersion: registry.defaultModelVersion
    },
    metrics: {
      fileCount: metrics.length,
      conditionRowSets: metrics.reduce((sum, item) => sum + item.conditionCount, 0),
      metricRows: metrics.reduce((sum, item) => sum + item.rowCount, 0)
    },
    multimorbidityMetrics: {
      fileCount: multimorbidityMetrics.length,
      combinations: multimorbidityMetrics.reduce((sum, item) => sum + item.combinationCount, 0),
      metricRows: multimorbidityMetrics.reduce((sum, item) => sum + item.rowCount, 0)
    }
  };
}

function validateComboDefinition(combo, label) {
  assert(isObject(combo), `${label} must be an object.`);
  REQUIRED_COMBO_KEYS.forEach((key) => {
    assert(nonEmptyString(combo[key]), `${label} is missing ${key}.`);
  });
}

function validateMetricTuple(tuple, rowFormat, label) {
  assert(Array.isArray(tuple), `${label} must be an array.`);
  assert(tuple.length === rowFormat.length, `${label} tuple length does not match row_format length.`);

  rowFormat.forEach((field, index) => {
    const value = tuple[index];
    if (NULLABLE_NUMBER_FIELDS.has(field)) {
      assert(isFiniteNumberOrNull(value), `${label} ${field} must be a finite number or null.`);
      return;
    }
    if (field === 'evidence_grade') {
      assert(value == null || ['A', 'B', 'C', 'D', 'E', 'F'].includes(value), `${label} evidence_grade is invalid.`);
      return;
    }
    if (field === 'validation_type') {
      assert(value == null || nonEmptyString(value), `${label} validation_type must be a string or null.`);
      return;
    }
    if (field === 'in_intended_use') {
      assert(value === 0 || value === 1 || typeof value === 'boolean', `${label} in_intended_use must be 0, 1, or boolean.`);
      return;
    }
    if (field === 'intended_use_level') {
      assert(nonEmptyString(value), `${label} intended_use_level must be a non-empty string.`);
      return;
    }
    if (field === 'warnings') {
      assert(Array.isArray(value), `${label} warnings must be an array.`);
      value.forEach((warning, warningIndex) => {
        assert(nonEmptyString(warning), `${label} warnings[${warningIndex}] must be a non-empty string.`);
      });
    }
  });
}
