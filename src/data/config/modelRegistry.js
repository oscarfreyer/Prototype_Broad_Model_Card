export const MODEL_REGISTRY = [
  {
    model_name: 'SynGPT',
    model_release: '1.0',
    model_version: 'SynGPT-1.0',
    display_name: 'SynGPT-1.0',
    default_use_case: 'Clinician Facing CDSS',
    use_cases: ['Clinician Facing CDSS', 'Discharge letter generation'],
    status: 'ACTIVE',
    effects: { perf: -0.055, evidence: 0.9, ci: 0.014 }
  },
  {
    model_name: 'SynGPT',
    model_release: '2.0',
    model_version: 'SynGPT-2.0',
    display_name: 'SynGPT-2.0',
    default_use_case: 'Discharge letter generation',
    use_cases: ['Clinician Facing CDSS', 'Discharge letter generation'],
    status: 'ACTIVE',
    effects: { perf: 0.03, evidence: 1.08, ci: -0.007 }
  }
];

export const MODEL_VERSION_OPTIONS = MODEL_REGISTRY.map((entry) => entry.model_version);

export const MODEL_EFFECTS_BY_VERSION = Object.fromEntries(
  MODEL_REGISTRY.map((entry) => [entry.model_version, entry.effects])
);

export const DEFAULT_MODEL_VERSION = 'SynGPT-2.0';
