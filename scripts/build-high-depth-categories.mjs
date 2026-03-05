import fs from 'node:fs';
import path from 'node:path';

const CHAPTERS_IN_APP = new Set([
  '01',
  '02',
  '03',
  '04',
  '05',
  '06',
  '07',
  '08',
  '09',
  '10',
  '11',
  '12',
  '13',
  '14',
  '15',
  '16',
  '17',
  '18',
  '19',
  '20',
  '22'
]);

function stripQuotes(value) {
  const raw = String(value ?? '').trim();
  if (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) {
    return raw.slice(1, -1);
  }
  return raw;
}

function normalizeTitle(value) {
  const title = stripQuotes(value)
    .replace(/\s+/g, ' ')
    .trim();
  return title.replace(/^(?:-\s*)+/, '').trim();
}

function parseTsvRow(line) {
  return line.split('\t');
}

function getColumnIndex(headers, name) {
  return headers.findIndex((header) => header.trim().toLowerCase() === name.toLowerCase());
}

function stemCode(code) {
  if (!code || !code.includes('.')) {
    return code || null;
  }
  return code.replace(/\.[^.]+$/, '');
}

function main() {
  const sourcePath =
    process.argv[2] ||
    '/Users/oscarfreyer/Downloads/SimpleTabulation-ICD-11-MMS-en-2/SimpleTabulation-ICD-11-MMS-en.txt';
  const outputPath = process.argv[3] || path.resolve('src/data/icd11HighDepthCategories.js');

  const raw = fs.readFileSync(sourcePath, 'utf8');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  if (!lines.length) {
    throw new Error(`No rows found in ${sourcePath}`);
  }

  const header = parseTsvRow(lines[0].replace(/^\uFEFF/, ''));
  const indexes = {
    foundationUri: getColumnIndex(header, 'Foundation URI'),
    code: getColumnIndex(header, 'Code'),
    title: getColumnIndex(header, 'Title'),
    classKind: getColumnIndex(header, 'ClassKind'),
    depthInKind: getColumnIndex(header, 'DepthInKind'),
    chapterNo: getColumnIndex(header, 'ChapterNo'),
    grouping1: getColumnIndex(header, 'Grouping1'),
    parent: getColumnIndex(header, 'Parent')
  };

  Object.entries(indexes).forEach(([label, index]) => {
    if (index < 0) {
      throw new Error(`Missing expected column "${label}" in ${sourcePath}`);
    }
  });

  const categoriesByCode = new Map();
  const rowByFoundationUri = new Map();

  for (let rowIndex = 1; rowIndex < lines.length; rowIndex += 1) {
    const columns = parseTsvRow(lines[rowIndex]);
    const foundationUri = stripQuotes(columns[indexes.foundationUri]);
    const code = stripQuotes(columns[indexes.code]);
    const classKind = stripQuotes(columns[indexes.classKind]).toLowerCase();
    const depthInKind = Number(stripQuotes(columns[indexes.depthInKind]));
    const chapterNo = stripQuotes(columns[indexes.chapterNo]);
    const grouping1 = stripQuotes(columns[indexes.grouping1]);
    const parentUri = stripQuotes(columns[indexes.parent]);
    const title = normalizeTitle(columns[indexes.title]);

    if (foundationUri) {
      rowByFoundationUri.set(foundationUri, { code, classKind, depthInKind });
    }

    if (classKind === 'category' && code) {
      categoriesByCode.set(code, {
        code,
        title,
        depthInKind,
        chapterNo,
        grouping1,
        parentUri
      });
    }
  }

  function resolveAnchorCode(code) {
    let current = categoriesByCode.get(code) || null;
    let guard = 0;
    while (current && current.depthInKind > 1 && guard < 64) {
      if (!current.parentUri) {
        return stemCode(current.code);
      }
      const parent = rowByFoundationUri.get(current.parentUri);
      if (!parent || parent.classKind !== 'category' || !parent.code) {
        return stemCode(current.code);
      }
      current = categoriesByCode.get(parent.code) || null;
      guard += 1;
    }
    return current && current.depthInKind === 1 ? current.code : null;
  }

  const byBlock = {};
  let totalCount = 0;

  categoriesByCode.forEach((category) => {
    if (!CHAPTERS_IN_APP.has(category.chapterNo)) {
      return;
    }
    if (category.depthInKind <= 1) {
      return;
    }
    if (!category.grouping1 || !category.grouping1.startsWith('BlockL1-')) {
      return;
    }

    const anchorCode = resolveAnchorCode(category.code);
    if (!anchorCode) {
      return;
    }

    if (!byBlock[category.grouping1]) {
      byBlock[category.grouping1] = [];
    }

    byBlock[category.grouping1].push([category.code, category.title, category.depthInKind, anchorCode]);
    totalCount += 1;
  });

  const sortedBlocks = Object.keys(byBlock).sort((a, b) => a.localeCompare(b));
  sortedBlocks.forEach((blockId) => {
    byBlock[blockId].sort((a, b) => {
      const depthDelta = a[2] - b[2];
      if (depthDelta !== 0) {
        return depthDelta;
      }
      return a[0].localeCompare(b[0]);
    });
  });

  const output = `export const ICD11_HIGH_DEPTH_CATEGORIES_BY_BLOCK = ${JSON.stringify(byBlock, null, 2)};

export const ICD11_HIGH_DEPTH_CATEGORY_COUNT = ${totalCount};
`;

  fs.writeFileSync(outputPath, output, 'utf8');
  console.log(`Wrote ${totalCount} high-depth categories across ${sortedBlocks.length} blocks to ${outputPath}`);
}

main();
