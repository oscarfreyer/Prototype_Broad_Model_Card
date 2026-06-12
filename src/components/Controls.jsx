import { memo } from 'react';

function Controls({
  projectName,
  taskMode,
  taskModeOptions,
  onTaskModeChange,
  ageLens,
  ageLensOptions,
  onAgeLensChange,
  sexLens,
  sexLensOptions,
  onSexLensChange,
  ethnicityLens,
  ethnicityLensOptions,
  onEthnicityLensChange,
  modelVersion,
  modelVersionOptions,
  onModelVersionChange,
  viewMode,
  viewModes,
  onViewModeChange,
  layoutMode,
  layoutModes,
  onLayoutModeChange,
  showGroupBorders,
  onToggleGroupBorders,
  onExport,
  breadcrumbItems,
  onBreadcrumbSelect,
  currentLevel,
  visibleTileCount,
  searchValue,
  onSearchChange,
  onSearchSubmit,
  searchStatus,
  onBack,
  canGoBack
}) {
  return (
    <header className="top-controls">
      <div className="controls-head">
        <div className="title-block">
          <div className="title-row">
            <h1>{projectName}</h1>
            <div className="title-help">
              <button
                type="button"
                className="help-trigger"
                aria-label="Project help"
                aria-describedby="project-help-tooltip"
              >
                ?
              </button>
              <div className="help-popover" id="project-help-tooltip" role="tooltip">
                <p>
                  Spatial Modelcard is an interactive ICD-11 map for exploring AI model quality across conditions and
                  demographic lenses.
                </p>
                <p>
                  Main functions: switch use case/model filters, compare Overall/Performance/Evidence/Intended use
                  metrics, and inspect detailed evidence for each concept.
                </p>
                <p>
                  How to interact: hover or click tiles in the atlas, use Search to jump to a condition, and use
                  breadcrumbs or Back to move between hierarchy levels.
                </p>
              </div>
            </div>
          </div>
          <p>
            {currentLevel === 0 ? 'Atlas view' : 'Chapter view'} | {visibleTileCount} bubbles
          </p>
        </div>

        <div className="filter-row">
          <label className="control-field">
            Use case
            <select value={taskMode} onChange={(event) => onTaskModeChange(event.target.value)}>
              {taskModeOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>

          <label className="control-field">
            Age
            <select value={ageLens} onChange={(event) => onAgeLensChange(event.target.value)}>
              {ageLensOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>

          <label className="control-field">
            Sex
            <select value={sexLens} onChange={(event) => onSexLensChange(event.target.value)}>
              {sexLensOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>

          <label className="control-field">
            Ethnicity
            <select value={ethnicityLens} onChange={(event) => onEthnicityLensChange(event.target.value)}>
              {ethnicityLensOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>

          <label className="control-field">
            Model
            <select value={modelVersion} onChange={(event) => onModelVersionChange(event.target.value)}>
              {modelVersionOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="utility-row">
        <div className="mode-controls">
          <label className="control-field">
            Metric
            <select value={viewMode} onChange={(event) => onViewModeChange(event.target.value)}>
              {viewModes.map((mode) => (
                <option key={mode} value={mode}>
                  {mode}
                </option>
              ))}
            </select>
          </label>

          <label className="control-field">
            View mode
            <select
              value={layoutMode}
              onChange={(event) => onLayoutModeChange(event.target.value)}
              disabled={layoutModes.length === 1}
            >
              {layoutModes.map((mode) => (
                <option key={mode} value={mode}>
                  {mode}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className={`toggle-btn compact${showGroupBorders ? ' active' : ''}`}
            onClick={onToggleGroupBorders}
            title="Toggle group borders and labels"
          >
            Labels {showGroupBorders ? 'On' : 'Off'}
          </button>
        </div>

        <form
          className="search-group"
          onSubmit={(event) => {
            event.preventDefault();
            onSearchSubmit();
          }}
        >
          <label className="control-field">
            Search
            <input
              type="search"
              value={searchValue}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="ICD-11 code or partial name"
            />
          </label>
          <button type="submit" className="control-btn secondary">
            Go
          </button>
        </form>

        <div className="action-group">
          <button type="button" className="control-btn secondary" onClick={onExport}>
            Export JSON
          </button>
          <button type="button" className="control-btn tertiary back-btn" onClick={onBack} disabled={!canGoBack}>
            Back
          </button>
        </div>
      </div>

      {searchStatus ? <p className="search-status">{searchStatus}</p> : null}

      <nav className="breadcrumb" aria-label="Current zoom path">
        {breadcrumbItems.map((item, index) => (
          <div className="crumb-wrap" key={`${item.label}-${item.depth}`}>
            <button
              type="button"
              className={`crumb-btn${index === breadcrumbItems.length - 1 ? ' active' : ''}`}
              onClick={() => onBreadcrumbSelect(item.depth)}
            >
              {item.label}
            </button>
            {index < breadcrumbItems.length - 1 ? <span className="crumb-sep">/</span> : null}
          </div>
        ))}
      </nav>
    </header>
  );
}

const MemoizedControls = memo(Controls);
MemoizedControls.displayName = 'Controls';

export default MemoizedControls;
