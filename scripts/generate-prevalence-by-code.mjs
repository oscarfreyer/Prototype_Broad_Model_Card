import fs from 'node:fs';
import path from 'node:path';
import { ICD11_CHAPTER_HIERARCHY } from '../src/data/icd11Hierarchy.js';
import { ICD11_HIGH_DEPTH_CATEGORIES_BY_BLOCK } from '../src/data/icd11HighDepthCategories.js';
import { PREVALENCE_DATASET } from '../src/data/config/prevalenceDataset.js';
import { prevalenceTierForScore } from '../src/data/prevalenceTiers.js';

const DEFAULT_SEED = 20260302;

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function round(value, digits = 4) {
  return Number(value.toFixed(digits));
}

function hashString(input) {
  let hash = 2166136261;
  const text = String(input || '');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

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

function keyedRng(seed, ...parts) {
  let combined = seed >>> 0;
  parts.forEach((part) => {
    combined ^= hashString(String(part));
    combined = Math.imul(combined, 2654435761) >>> 0;
  });
  return mulberry32(combined >>> 0);
}

function normalizeTitle(value) {
  const raw = String(value || '').trim().toLowerCase();
  return raw.replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function compileRules(rules, label) {
  if (!Array.isArray(rules)) {
    throw new Error(`${label} must be an array`);
  }
  return rules.map((rule, index) => {
    const source = String(rule?.pattern || '').trim();
    if (!source) {
      throw new Error(`${label}[${index}] is missing pattern`);
    }
    const adjustment = Number(rule?.adjustment);
    if (!Number.isFinite(adjustment)) {
      throw new Error(`${label}[${index}] adjustment must be numeric`);
    }
    return { pattern: new RegExp(source, 'i'), adjustment };
  });
}

function estimatePrevalenceScore({
  seed,
  chapterNo,
  blockTitle,
  categoryTitle,
  conditionId,
  chapterBaseByNo,
  commonRules,
  rareRules
}) {
  const text = `${normalizeTitle(blockTitle)} ${normalizeTitle(categoryTitle)}`;
  const override = PREVALENCE_DATASET.condition_overrides_by_id?.[conditionId];
  if (Number.isFinite(override)) {
    return round(clamp(override, PREVALENCE_DATASET.min_score ?? 0.03, PREVALENCE_DATASET.max_score ?? 0.97));
  }

  let score = chapterBaseByNo[chapterNo] ?? 0.35;

  commonRules.forEach(({ pattern, adjustment }) => {
    if (pattern.test(text)) {
      score += adjustment;
    }
  });
  rareRules.forEach(({ pattern, adjustment }) => {
    if (pattern.test(text)) {
      score += adjustment;
    }
  });

  if (/other specified|unspecified/.test(text)) {
    score += PREVALENCE_DATASET.unspecified_adjustment ?? -0.04;
  }
  if (/ungrouped categories/.test(text)) {
    score += PREVALENCE_DATASET.ungrouped_categories_adjustment ?? -0.06;
  }

  const rng = keyedRng(seed, 'prevalence', conditionId);
  score += (rng() - 0.5) * (PREVALENCE_DATASET.noise_amplitude ?? 0.12);
  score = clamp(score, PREVALENCE_DATASET.min_score ?? 0.03, PREVALENCE_DATASET.max_score ?? 0.97);
  return round(score);
}

function main() {
  const seedArg = Number.parseInt(process.argv[2] || '', 10);
  const seed = Number.isInteger(seedArg) ? seedArg : DEFAULT_SEED;
  const outputPath = process.argv[3] || path.resolve('src/data/config/prevalenceByCode.js');

  const chapterBaseByNo = PREVALENCE_DATASET.chapter_base_by_no || {};
  const commonRules = compileRules(PREVALENCE_DATASET.common_title_rules || [], 'common_title_rules');
  const rareRules = compileRules(PREVALENCE_DATASET.rare_title_rules || [], 'rare_title_rules');

  const scoresByCode = {};

  const upsertScore = ({ chapterNo, blockTitle, categoryTitle, conditionId }) => {
    if (!conditionId || Object.prototype.hasOwnProperty.call(scoresByCode, conditionId)) {
      return;
    }
    scoresByCode[conditionId] = prevalenceTierForScore(estimatePrevalenceScore({
      seed,
      chapterNo,
      blockTitle,
      categoryTitle,
      conditionId,
      chapterBaseByNo,
      commonRules,
      rareRules
    }));
  };

  ICD11_CHAPTER_HIERARCHY.forEach((chapter) => {
    chapter.blocks.forEach((block) => {
      block.categories.forEach((category) => {
        upsertScore({
          chapterNo: chapter.chapterNo,
          blockTitle: block.blockTitle,
          categoryTitle: category.title,
          conditionId: category.code
        });
      });

      const highDepth = ICD11_HIGH_DEPTH_CATEGORIES_BY_BLOCK[block.blockId] || [];
      highDepth.forEach(([conditionId, title]) => {
        upsertScore({
          chapterNo: chapter.chapterNo,
          blockTitle: block.blockTitle,
          categoryTitle: title,
          conditionId
        });
      });
    });
  });

  const sortedCodes = Object.keys(scoresByCode).sort((a, b) => a.localeCompare(b));
  const sortedScores = {};
  sortedCodes.forEach((code) => {
    sortedScores[code] = scoresByCode[code];
  });

  const payload = {
    dataset_id: `${PREVALENCE_DATASET.dataset_id}-codes`,
    source_dataset_id: PREVALENCE_DATASET.dataset_id,
    seed,
    min_score: PREVALENCE_DATASET.min_score ?? 0.03,
    max_score: PREVALENCE_DATASET.max_score ?? 0.97,
    code_count: sortedCodes.length,
    generated_at: new Date().toISOString(),
    scores_by_code: sortedScores
  };

  const source = `export const PREVALENCE_BY_CODE_DATASET = ${JSON.stringify(payload, null, 2)};

export const PREVALENCE_BY_CODE = PREVALENCE_BY_CODE_DATASET.scores_by_code;
`;

  fs.writeFileSync(outputPath, source, 'utf8');
  console.log(`Wrote ${sortedCodes.length} prevalence tiers to ${outputPath}`);
}

main();
