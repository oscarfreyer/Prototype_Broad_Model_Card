export function variantsForRegistryEntry(entry) {
  if (!Array.isArray(entry?.use_case_variants)) {
    return [];
  }

  return entry.use_case_variants
    .map((variant) => {
      const multimorbidityMetricsFile = String(variant?.multimorbidity_metrics_file || '').trim();
      return {
        use_case: String(variant?.use_case || '').trim(),
        metrics_file: String(variant?.metrics_file || '').trim(),
        ...(multimorbidityMetricsFile
          ? { multimorbidity_metrics_file: multimorbidityMetricsFile }
          : {})
      };
    })
    .filter((variant) => variant.use_case.length > 0 && variant.metrics_file.length > 0);
}

export function normalizeModelRegistry(registry) {
  const grouped = new Map();

  (registry?.models || []).forEach((rawModel) => {
    const modelVersion = String(rawModel?.model_version || '').trim();
    if (!modelVersion) {
      return;
    }

    if (!grouped.has(modelVersion)) {
      grouped.set(modelVersion, {
        model_version: modelVersion,
        model_name: rawModel.model_name || null,
        model_release: rawModel.model_release || null,
        display_name: rawModel.display_name || modelVersion,
        status: rawModel.status || 'ACTIVE',
        effects: rawModel.effects || null,
        capabilities: rawModel.capabilities || null,
        default_use_case: String(rawModel.default_use_case || '').trim() || null,
        use_case_variants: []
      });
    }

    const entry = grouped.get(modelVersion);
    variantsForRegistryEntry(rawModel).forEach((variant) => {
      const exists = entry.use_case_variants.some(
        (current) => current.use_case === variant.use_case && current.metrics_file === variant.metrics_file
      );
      if (!exists) {
        entry.use_case_variants.push(variant);
        return;
      }

      if (variant.multimorbidity_metrics_file) {
        const current = entry.use_case_variants.find(
          (candidate) => candidate.use_case === variant.use_case && candidate.metrics_file === variant.metrics_file
        );
        if (current && !current.multimorbidity_metrics_file) {
          current.multimorbidity_metrics_file = variant.multimorbidity_metrics_file;
        }
      }
    });
  });

  return Array.from(grouped.values()).map((entry) => ({
    ...entry,
    default_use_case: entry.default_use_case || entry.use_case_variants[0]?.use_case || null
  }));
}
