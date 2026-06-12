export const PREVALENCE_TIERS = Object.freeze([
  'very_rare',
  'rare',
  'uncommon',
  'common',
  'very_common'
]);

export const PREVALENCE_TIER_LABELS = Object.freeze({
  very_rare: 'Very rare',
  rare: 'Rare',
  uncommon: 'Uncommon',
  common: 'Common',
  very_common: 'Very common'
});

export const PREVALENCE_TIER_WEIGHTS = Object.freeze({
  very_rare: 1,
  rare: 2,
  uncommon: 3,
  common: 4,
  very_common: 5
});

export const PREVALENCE_TIER_SCORES = Object.freeze({
  very_rare: 0.04,
  rare: 0.12,
  uncommon: 0.25,
  common: 0.45,
  very_common: 0.7
});

const PREVALENCE_TIER_ALIASES = Object.freeze({
  veryrare: 'very_rare',
  very_rare: 'very_rare',
  very_rare_disease: 'very_rare',
  rare: 'rare',
  rare_disease: 'rare',
  uncommon: 'uncommon',
  less_common: 'uncommon',
  common: 'common',
  verycommon: 'very_common',
  very_common: 'very_common'
});

function normalizeTierText(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function normalizePrevalenceTier(value) {
  const normalized = normalizeTierText(value);
  return PREVALENCE_TIER_ALIASES[normalized] || null;
}

export function prevalenceScoreForTier(tier) {
  const normalizedTier = normalizePrevalenceTier(tier);
  return normalizedTier ? PREVALENCE_TIER_SCORES[normalizedTier] : null;
}

export function prevalenceTierForScore(score) {
  if (!Number.isFinite(score)) {
    return null;
  }
  if (score >= 0.6) {
    return 'very_common';
  }
  if (score >= 0.35) {
    return 'common';
  }
  if (score >= 0.18) {
    return 'uncommon';
  }
  if (score >= 0.08) {
    return 'rare';
  }
  return 'very_rare';
}

export function prevalenceWeightForTier(tier) {
  const normalizedTier = normalizePrevalenceTier(tier);
  return normalizedTier ? PREVALENCE_TIER_WEIGHTS[normalizedTier] : 1;
}

export function prevalenceWeightForScore(score) {
  return prevalenceWeightForTier(prevalenceTierForScore(score));
}

export function prevalenceLabelForScore(score) {
  const tier = prevalenceTierForScore(score);
  return tier ? PREVALENCE_TIER_LABELS[tier] : 'Unknown rarity';
}

export function normalizePrevalenceValue(value, {
  min = 0.01,
  max = 0.99,
  fallback = null
} = {}) {
  const tierScore = prevalenceScoreForTier(value);
  if (Number.isFinite(tierScore)) {
    return Math.min(max, Math.max(min, tierScore));
  }

  return fallback;
}
