import test from 'node:test';
import assert from 'node:assert/strict';
import {
  METRIC_ROW_FORMAT,
  validateMetricPayload,
  validateMultimorbidityMetricPayload,
  validateRuntimeTables
} from '../src/data/config/validateRuntimeTables.js';

const combo = {
  task_mode: 'CDSS',
  context: 'Clinical',
  age_lens: 'All ages',
  sex_lens: 'All sexes',
  ethnicity_lens: 'All ethnicities'
};

function metricTuple() {
  return [
    0.9,
    0.84,
    0.96,
    'B',
    1000,
    4,
    3,
    2,
    'clinical_study_multisite',
    1,
    1,
    'in_scope',
    ['clinician_review_required']
  ];
}

function atlasBaseFixture() {
  return {
    schema_version: 1,
    concepts: [
      { concept_id: 'CH-01', parent_id: null, level: 0, pt: 'Chapter', chapter_no: '01' },
      { concept_id: 'BL-01', parent_id: 'CH-01', level: 1, pt: 'Block', chapter_no: '01' },
      { concept_id: 'C-01', parent_id: 'BL-01', level: 2, pt: 'Condition', chapter_no: '01' }
    ],
    top_level_condition_ids: ['C-01'],
    combo_definitions: [combo],
    metric_axes: {
      task_mode: ['CDSS'],
      context: ['Clinical'],
      age_lens: ['All ages'],
      sex_lens: ['All sexes'],
      ethnicity_lens: ['All ethnicities']
    }
  };
}

function modelRegistryFixture() {
  return {
    schema_version: 1,
    default_model_version: 'Model-1',
    models: [
      {
        model_version: 'Model-1',
        display_name: 'Model 1',
        status: 'ACTIVE',
        default_use_case: 'CDSS',
        use_case_variants: [
          {
            use_case: 'CDSS',
            metrics_file: 'data/tables/models/model-1.cdss.metrics.json',
            multimorbidity_metrics_file: 'data/tables/models/model-1.cdss.multimorbidity.metrics.json'
          }
        ]
      }
    ]
  };
}

function metricPayloadFixture(overrides = {}) {
  return {
    schema_version: 1,
    model_version: 'Model-1',
    display_name: 'Model 1',
    use_case: 'CDSS',
    metric_axes: {
      task_mode: ['CDSS'],
      context: ['Clinical'],
      age_lens: ['All ages'],
      sex_lens: ['All sexes'],
      ethnicity_lens: ['All ethnicities']
    },
    combo_count: 1,
    combo_definitions: [combo],
    row_format: METRIC_ROW_FORMAT,
    rows_by_condition_id: {
      'C-01': [metricTuple()]
    },
    ...overrides
  };
}

function multimorbidityPayloadFixture(overrides = {}) {
  return {
    schema_version: 1,
    model_version: 'Model-1',
    display_name: 'Model 1',
    use_case: 'CDSS',
    metric_axes: {
      task_mode: ['CDSS'],
      context: ['Clinical'],
      age_lens: ['All ages'],
      sex_lens: ['All sexes'],
      ethnicity_lens: ['All ethnicities']
    },
    combo_count: 1,
    combo_definitions: [combo],
    row_format: METRIC_ROW_FORMAT,
    combinations: [
      {
        condition_ids: ['C-01', 'C-02'],
        label: 'Condition + Second condition',
        rows: [metricTuple()]
      }
    ],
    ...overrides
  };
}

test('validates a complete runtime table fixture', () => {
  const summary = validateRuntimeTables({
    atlasBase: {
      ...atlasBaseFixture(),
      concepts: [
        ...atlasBaseFixture().concepts,
        { concept_id: 'C-02', parent_id: 'BL-01', level: 2, pt: 'Second condition', chapter_no: '01' }
      ],
      top_level_condition_ids: ['C-01', 'C-02']
    },
    modelRegistry: modelRegistryFixture(),
    metricsByFile: {
      'data/tables/models/model-1.cdss.metrics.json': metricPayloadFixture()
    },
    multimorbidityMetricsByFile: {
      'data/tables/models/model-1.cdss.multimorbidity.metrics.json': multimorbidityPayloadFixture()
    }
  });

  assert.equal(summary.atlas.conceptCount, 4);
  assert.equal(summary.registry.modelCount, 1);
  assert.equal(summary.registry.variantCount, 1);
  assert.equal(summary.metrics.fileCount, 1);
  assert.equal(summary.metrics.metricRows, 1);
  assert.equal(summary.multimorbidityMetrics.fileCount, 1);
  assert.equal(summary.multimorbidityMetrics.combinations, 1);
});

test('rejects registry variants that point to missing metrics files', () => {
  assert.throws(
    () =>
      validateRuntimeTables({
        atlasBase: atlasBaseFixture(),
        modelRegistry: modelRegistryFixture(),
        metricsByFile: {},
        multimorbidityMetricsByFile: {}
      }),
    /missing metrics file/
  );
});

test('rejects metrics payloads with row format drift', () => {
  assert.throws(
    () =>
      validateMetricPayload(metricPayloadFixture({ row_format: ['perf'] }), {
        expectedModelVersion: 'Model-1',
        expectedUseCase: 'CDSS',
        topLevelConditionIds: new Set(['C-01'])
      }),
    /row_format/
  );
});

test('rejects metrics payloads whose rows no longer align with combos', () => {
  assert.throws(
    () =>
      validateMetricPayload(
        metricPayloadFixture({
          combo_count: 2,
          combo_definitions: [combo, { ...combo, age_lens: 'Age 65+' }]
        }),
        {
          expectedModelVersion: 'Model-1',
          expectedUseCase: 'CDSS',
          topLevelConditionIds: new Set(['C-01'])
        }
      ),
    /row count/
  );
});

test('rejects metrics payloads that do not match registry metadata', () => {
  assert.throws(
    () =>
      validateMetricPayload(metricPayloadFixture({ model_version: 'Model-2' }), {
        expectedModelVersion: 'Model-1',
        expectedUseCase: 'CDSS',
        topLevelConditionIds: new Set(['C-01'])
      }),
    /does not match registry/
  );
});

test('rejects registry variants that point to missing multimorbidity metrics files', () => {
  assert.throws(
    () =>
      validateRuntimeTables({
        atlasBase: {
          ...atlasBaseFixture(),
          concepts: [
            ...atlasBaseFixture().concepts,
            { concept_id: 'C-02', parent_id: 'BL-01', level: 2, pt: 'Second condition', chapter_no: '01' }
          ],
          top_level_condition_ids: ['C-01', 'C-02']
        },
        modelRegistry: modelRegistryFixture(),
        metricsByFile: {
          'data/tables/models/model-1.cdss.metrics.json': metricPayloadFixture()
        },
        multimorbidityMetricsByFile: {}
      }),
    /missing multimorbidity metrics file/
  );
});

test('rejects duplicate canonical multimorbidity combinations', () => {
  assert.throws(
    () =>
      validateMultimorbidityMetricPayload(
        multimorbidityPayloadFixture({
          combinations: [
            { condition_ids: ['C-01', 'C-02'], rows: [metricTuple()] },
            { condition_ids: ['C-02', 'C-01'], rows: [metricTuple()] }
          ]
        }),
        {
          expectedModelVersion: 'Model-1',
          expectedUseCase: 'CDSS',
          topLevelConditionIds: new Set(['C-01', 'C-02'])
        }
      ),
    /duplicate/
  );
});

test('rejects multimorbidity combinations with unknown condition ids', () => {
  assert.throws(
    () =>
      validateMultimorbidityMetricPayload(multimorbidityPayloadFixture(), {
        expectedModelVersion: 'Model-1',
        expectedUseCase: 'CDSS',
        topLevelConditionIds: new Set(['C-01'])
      }),
    /unknown condition/
  );
});
