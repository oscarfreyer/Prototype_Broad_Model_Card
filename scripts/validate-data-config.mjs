import { validateDataConfig } from '../src/data/config/validateDataConfig.js';

function main() {
  const summary = validateDataConfig();
  console.log('Data config validation passed.');
  console.log(
    JSON.stringify(
      {
        model: summary.model,
        prevalence: summary.prevalence,
        prevalenceByCode: summary.prevalenceByCode
      },
      null,
      2
    )
  );
}

main();
