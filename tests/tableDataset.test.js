import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTableDataset } from '../src/data/tableDataset.js';

const allCombo = {
  task_mode: 'CDSS',
  context: 'Clinical',
  age_lens: 'All ages',
  sex_lens: 'All sexes',
  ethnicity_lens: 'All ethnicities'
};

const specificCombo = {
  task_mode: 'CDSS',
  context: 'Clinical',
  age_lens: 'Age 18-39',
  sex_lens: 'Sex Female',
  ethnicity_lens: 'Ethnicity Asian'
};

function metricTuple(perf) {
  return [
    perf,
    perf - 0.02,
    perf + 0.02,
    'B',
    1000,
    4,
    3,
    2,
    'clinical_study_multisite',
    1,
    1,
    'in_scope',
    []
  ];
}

function buildFixtureDataset() {
  const rowFormat = [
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
  const baseData = {
    generated_at: '2026-01-01T00:00:00.000Z',
    meta: {},
    concepts: [
      { concept_id: 'CH-01', parent_id: null, level: 0, pt: 'Chapter', chapter_no: '01' },
      { concept_id: 'BL-01', parent_id: 'CH-01', level: 1, pt: 'Block', chapter_no: '01' },
      {
        concept_id: 'C-01',
        parent_id: 'BL-01',
        level: 2,
        depth_in_kind: 1,
        pt: 'Condition',
        chapter_no: '01'
      },
      {
        concept_id: 'C-02',
        parent_id: 'BL-01',
        level: 2,
        depth_in_kind: 1,
        pt: 'Second condition',
        chapter_no: '01'
      },
      {
        concept_id: 'C-03',
        parent_id: 'BL-01',
        level: 2,
        depth_in_kind: 1,
        pt: 'Third condition',
        chapter_no: '01'
      }
    ],
    top_level_condition_ids: ['C-01', 'C-02', 'C-03'],
    combo_definitions: [allCombo, specificCombo],
    metric_axes: {
      task_mode: ['CDSS'],
      context: ['Clinical'],
      age_lens: ['All ages', 'Age 18-39'],
      sex_lens: ['All sexes', 'Sex Female'],
      ethnicity_lens: ['All ethnicities', 'Ethnicity Asian']
    }
  };
  const modelMetricsData = {
    model_version: 'Model-1',
    use_case: 'CDSS',
    combo_definitions: [allCombo, specificCombo],
    metric_axes: baseData.metric_axes,
    row_format: rowFormat,
    rows_by_condition_id: {
      'C-01': [metricTuple(0.91), metricTuple(0.42)],
      'C-02': [metricTuple(0.82), metricTuple(0.51)],
      'C-03': [metricTuple(0.74), metricTuple(0.49)]
    }
  };
  const multimorbidityMetricsData = {
    schema_version: 1,
    model_version: 'Model-1',
    use_case: 'CDSS',
    metric_axes: baseData.metric_axes,
    combo_count: 2,
    combo_definitions: [allCombo, specificCombo],
    row_format: rowFormat,
    combinations: [
      {
        condition_ids: ['C-01', 'C-02'],
        label: 'Condition + Second condition',
        rows: [metricTuple(0.7), metricTuple(0.44)]
      },
      {
        condition_ids: ['C-01', 'C-02', 'C-03'],
        label: 'Condition + Second condition + Third condition',
        rows: [metricTuple(0.55), metricTuple(0.36)]
      }
    ]
  };

  return buildTableDataset({
    baseData,
    prevalenceData: {
      dataset_id: 'fixture',
      min_score: 0.03,
      max_score: 0.97,
      scores_by_code: { 'C-01': 'common', 'C-02': 'uncommon', 'C-03': 'rare' }
    },
    modelRegistry: {
      default_model_version: 'Model-1',
      models: [{ model_version: 'Model-1' }]
    },
    modelMetricsData,
    multimorbidityMetricsData,
    activeModelVersion: 'Model-1',
    activeUseCase: 'CDSS'
  });
}

test('uses an exact stored demographic row before aggregate fallback', () => {
  const dataset = buildFixtureDataset();

  assert.equal(dataset.getMetricRow('C-01', allCombo).perf, 0.91);
  assert.equal(dataset.getMetricRow('C-01', specificCombo).perf, 0.42);
});

test('reuses cached metric rows for repeated lookups', () => {
  const dataset = buildFixtureDataset();
  const first = dataset.getMetricRow('C-01', specificCombo);
  const second = dataset.getMetricRow('C-01', specificCombo);

  assert.strictEqual(second, first);
});

test('looks up multimorbidity rows by unordered canonical condition set', () => {
  const dataset = buildFixtureDataset();

  const forward = dataset.getMultimorbidityRow(['C-01', 'C-02'], allCombo);
  const reverse = dataset.getMultimorbidityRow(['C-02', 'C-01'], allCombo);

  assert.equal(forward.perf, 0.7);
  assert.equal(reverse.perf, 0.7);
  assert.deepEqual(forward.condition_ids, ['C-01', 'C-02']);
});

test('returns data-driven multimorbidity candidates for the next disease', () => {
  const dataset = buildFixtureDataset();

  assert.deepEqual(dataset.getMultimorbidityCandidateIds([]), ['C-01', 'C-02', 'C-03']);
  assert.deepEqual(dataset.getMultimorbidityCandidateIds(['C-01']), ['C-02']);
  assert.deepEqual(dataset.getMultimorbidityCandidateIds(['C-01', 'C-02']), ['C-03']);
  assert.deepEqual(dataset.getMultimorbidityCandidateIds(['C-01', 'C-03']), ['C-02']);
});

test('uses multimorbidity display rows for candidates and weakest rollups', () => {
  const dataset = buildFixtureDataset();

  assert.equal(dataset.getMultimorbidityDisplayRow('C-02', ['C-01'], allCombo, 'Performance').perf, 0.7);
  assert.equal(dataset.getMultimorbidityDisplayRow('C-03', ['C-01', 'C-02'], allCombo, 'Performance').perf, 0.55);
  assert.equal(dataset.getMultimorbidityDisplayRow('BL-01', ['C-01'], allCombo, 'Performance').perf, 0.7);
  assert.equal(dataset.getMultimorbidityDisplayRow('C-03', ['C-01'], allCombo, 'Performance'), null);
});
