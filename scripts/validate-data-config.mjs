import fs from 'node:fs';
import path from 'node:path';
import {
  validateDataConfig,
  validatePrevalenceByCodeDataset
} from '../src/data/config/validateDataConfig.js';
import {
  normalizeRuntimeMetricsPath,
  validateRuntimeModelRegistry,
  validateRuntimeTables
} from '../src/data/config/validateRuntimeTables.js';

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function loadRuntimeTables(tablesDir = path.resolve('public/data/tables')) {
  const atlasBase = readJson(path.join(tablesDir, 'atlas-base.json'));
  const modelRegistry = readJson(path.join(tablesDir, 'model-registry.json'));
  const registrySummary = validateRuntimeModelRegistry(modelRegistry);
  const metricsByFile = new Map();
  const multimorbidityMetricsByFile = new Map();
  const modelsDir = path.join(tablesDir, 'models');
  const discoveredMetricsFiles = new Set(
    fs.readdirSync(modelsDir)
      .filter((fileName) => fileName.endsWith('.metrics.json'))
      .map((fileName) => `data/tables/models/${fileName}`)
  );
  const referencedMetricsFiles = new Set();
  registrySummary.variants.forEach((variant) => {
    const metricsFile = normalizeRuntimeMetricsPath(variant.metrics_file);
    referencedMetricsFiles.add(metricsFile);
    const absolutePath = path.resolve('public', metricsFile);
    metricsByFile.set(metricsFile, readJson(absolutePath));
    if (variant.multimorbidity_metrics_file) {
      const multimorbidityMetricsFile = normalizeRuntimeMetricsPath(variant.multimorbidity_metrics_file);
      referencedMetricsFiles.add(multimorbidityMetricsFile);
      const multimorbidityAbsolutePath = path.resolve('public', multimorbidityMetricsFile);
      multimorbidityMetricsByFile.set(multimorbidityMetricsFile, readJson(multimorbidityAbsolutePath));
    }
  });
  discoveredMetricsFiles.forEach((metricsFile) => {
    if (!referencedMetricsFiles.has(metricsFile)) {
      throw new Error(`Runtime metrics file "${metricsFile}" is not referenced by model-registry.json.`);
    }
  });

  return {
    atlasBase,
    modelRegistry,
    metricsByFile,
    multimorbidityMetricsByFile
  };
}

function main() {
  const summary = validateDataConfig();
  const runtimePrevalencePath = path.resolve('public/data/tables/prevalence_by_code.json');
  const runtimePrevalenceByCode = fs.existsSync(runtimePrevalencePath)
    ? validatePrevalenceByCodeDataset(readJson(runtimePrevalencePath))
    : null;
  const runtimeTables = validateRuntimeTables(loadRuntimeTables());
  console.log('Data config validation passed.');
  console.log(
    JSON.stringify(
      {
        model: summary.model,
        prevalence: summary.prevalence,
        prevalenceByCode: summary.prevalenceByCode,
        runtimePrevalenceByCode,
        runtimeTables
      },
      null,
      2
    )
  );
}

main();
