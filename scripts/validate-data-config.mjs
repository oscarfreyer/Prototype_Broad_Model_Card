import fs from 'node:fs';
import path from 'node:path';
import {
  validateDataConfig,
  validatePrevalenceByCodeDataset
} from '../src/data/config/validateDataConfig.js';

function main() {
  const summary = validateDataConfig();
  const runtimePrevalencePath = path.resolve('public/data/tables/prevalence_by_code.json');
  const runtimePrevalenceByCode = fs.existsSync(runtimePrevalencePath)
    ? validatePrevalenceByCodeDataset(JSON.parse(fs.readFileSync(runtimePrevalencePath, 'utf8')))
    : null;
  console.log('Data config validation passed.');
  console.log(
    JSON.stringify(
      {
        model: summary.model,
        prevalence: summary.prevalence,
        prevalenceByCode: summary.prevalenceByCode,
        runtimePrevalenceByCode
      },
      null,
      2
    )
  );
}

main();
