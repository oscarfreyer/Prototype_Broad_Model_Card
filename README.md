# Project Spatial Modelcard

A Vite + React app for exploring a synthetic ICD-11 modelcard atlas.

## Agent Workflow

Repository-wide agent instructions are in [`AGENTS.md`](AGENTS.md). Persistent project context and the development record are maintained in [`.agents/`](.agents/readme.md). Agents must read `.agents/summary.md` and `.agents/log.md` before making changes.

## Tech Stack

- React 18
- Vite 5
- Plain JavaScript

## Getting Started

Prerequisites:
- Node.js 20+
- npm

Install and run:

```bash
npm install
npm run dev
```

Default local URLs:
- App: `http://localhost:5173/`
- Admin: `http://localhost:5173/admin.html`

## Available Scripts

```bash
npm run dev
npm run build
npm test
npm run preview
npm run build-data-tables
npm run generate-prevalence-by-code
npm run validate-data-config
```

## Runtime Data

The app reads runtime data from `public/data/tables`:
- `atlas-base.json`: concept hierarchy, metric axes, combo definitions
- `prevalence_by_code.json`: canonical `ICD code -> commonness tier` map (`very_rare`, `rare`, `uncommon`, `common`, `very_common`); the legacy `scores_by_code` field stores these tier strings, and numeric values are rejected
- `model-registry.json`: model list and use-case variants
- `models/<model_version>.metrics.json`: one model/version per use case

## Creating and Updating Models

Option 1: Admin app
1. Run `npm run dev`.
2. Open `http://localhost:5173/admin.html`.
3. Generate model files and download:
   - `model-registry.json`
   - `<model_version>.<use_case>.metrics.json`
4. Move downloaded files into `public/data/tables` (and `public/data/tables/models` for metrics files).

Option 2: Manual edits
1. Edit `public/data/tables/model-registry.json`:
   - set startup default via `models[].default_use_case`
   - add/remove variants via `models[].use_case_variants[]`
2. Edit prevalence/commonness in the `scores_by_code` tier map in `public/data/tables/prevalence_by_code.json`.
3. Restart dev server if needed.

## Project Structure

```text
src/
  components/      UI components
  data/            table loading and normalization
  layout/          atlas layout logic
  admin/           admin app entry and UI
public/data/tables/ runtime data files
scripts/           data generation and maintenance scripts
```
