# SiteLens

A Bangkok site-feasibility workspace built around a deterministic analysis engine, real mapped context, and explicit source evidence.

This repository is the product foundation. The bundled reference rules and illustrative study boundaries are for screening. They do not establish a parcel's legal zoning or constitute development approval. The overall assessment remains indeterminate when required evidence is missing.

## Local development

Use Node.js 24 LTS (see `.nvmrc`) and npm.

```sh
npm ci
npm run dev
```

The application runs at `http://127.0.0.1:5173`. External API keys are not required. Context data is bundled locally; the app does not query Overpass at runtime.

```sh
npm run typecheck
npm test
npm run build
npm run preview
```

The static production artifact is `dist/`. `npm run check` runs the type checker, unit tests, and production build. Context refresh and source provenance are documented in `docs/DATA.md`.

Browser integration checks use Chromium through Playwright:

```sh
npx playwright install chromium
npm run test:e2e
```

These checks cover saved studies, live program changes, current-result exports, invalid plot recovery, and a narrow viewport. The test runner manages its own local server on port 5187.

## Workspace

| Package | Responsibility |
| --- | --- |
| `apps/web` | Scenario editing, plan and 3D views, Web Worker orchestration, local save, JSON export |
| `packages/domain` | Serializable domain contracts, units, evidence, and source references |
| `packages/engine` | Projection, geometry validation, envelopes, candidate generation, and findings |
| `packages/data` | Versioned context snapshot and reference rule profile |
| `scripts/data` | Explicit context refresh, cache, normalization, and provenance |

## Working principles

- Floor area is measured from the exact per-level polygons shown in the scene. The floor ledger, metrics, findings, and export share the same assessment.
- OSR uses gross floor area as its denominator. Land open-space share is a distinct constraint.
- Coordinates are stored as longitude/latitude and projected to local metres for calculation and rendering.
- Assumed plot boundaries, estimated context attributes, unconfirmed zones, and incomplete rules stay visible.
- Geometry runs in a Web Worker; older responses cannot overwrite current inputs. Saved study inputs are validated and cannot replace reference rules or promote evidence.
- Context downloads happen explicitly during development. A source outage does not block the analysis workspace.

See [the brief](docs/BRIEF.md), [architecture](docs/ARCHITECTURE.md), [engine behavior](docs/ENGINE.md), [data provenance](docs/DATA.md), [rule verification](docs/research/regulations.md), and [release gates](docs/ROADMAP.md).

## Data and privacy

OpenStreetMap extracts and derivatives retain their own ODbL attribution and obligations, documented alongside the dataset. Project code and external datasets have separate licensing. Saved studies remain in browser local storage until the user exports a JSON assessment. No analytics, account service, or remote study upload is configured.

Assignment credentials, private responses, and raw AI transcripts belong outside this repository. No deployment, public repository, or assignment submission is created by the initialization scripts.

For a visual overview, open [the architecture map](docs/architecture.html). The source-backed structure and ownership guide is [docs/STRUCTURE.md](docs/STRUCTURE.md).
