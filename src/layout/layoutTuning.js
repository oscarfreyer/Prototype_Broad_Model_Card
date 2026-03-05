import { DEFAULT_LAYOUT_TUNING } from './layoutTuning.default.js';
import { GENERATED_LAYOUT_TUNING } from './layoutTuning.generated.js';

const merged = {
  ...DEFAULT_LAYOUT_TUNING,
  ...GENERATED_LAYOUT_TUNING
};

Object.keys(DEFAULT_LAYOUT_TUNING).forEach((key) => {
  const value = merged[key];
  if (!Number.isFinite(value)) {
    merged[key] = DEFAULT_LAYOUT_TUNING[key];
  }
});

merged.balancedColumnSpan = Math.max(1, Math.round(merged.balancedColumnSpan));
merged.rectColumnSpan = Math.max(1, Math.round(merged.rectColumnSpan));
merged.runWidthTopN = Math.max(1, Math.round(merged.runWidthTopN));

export const LAYOUT_TUNING = Object.freeze(merged);
