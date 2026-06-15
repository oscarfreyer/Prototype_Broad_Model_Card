import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeModelRegistry,
  variantsForRegistryEntry
} from '../src/data/modelRegistry.js';

test('normalizes and deduplicates current registry variants', () => {
  const registry = {
    models: [
      {
        model_version: 'Model-1',
        display_name: 'Model 1',
        default_use_case: 'Use A',
        use_case_variants: [
          { use_case: 'Use A', metrics_file: 'a.json', multimorbidity_metrics_file: 'a.multi.json' },
          { use_case: 'Use A', metrics_file: 'a.json' }
        ]
      },
      {
        model_version: 'Model-1',
        use_case_variants: [{ use_case: 'Use B', metrics_file: 'b.json' }]
      }
    ]
  };

  const [model] = normalizeModelRegistry(registry);

  assert.equal(model.model_version, 'Model-1');
  assert.equal(model.default_use_case, 'Use A');
  assert.deepEqual(model.use_case_variants, [
    { use_case: 'Use A', metrics_file: 'a.json', multimorbidity_metrics_file: 'a.multi.json' },
    { use_case: 'Use B', metrics_file: 'b.json' }
  ]);
});

test('ignores obsolete single-use-case registry fields', () => {
  assert.deepEqual(
    variantsForRegistryEntry({ use_case: 'Legacy', metrics_file: 'legacy.json' }),
    []
  );
});
