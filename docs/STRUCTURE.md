# Repository structure

The project is an npm workspace. The package boundary follows a responsibility, not a deployment. The web application is the only deployable artifact today.

```text
.
├── apps/web/                         Browser application
│   ├── index.html                    Document and entry point
│   ├── vite.config.ts                Development server and static production build
│   └── src/
│       ├── main.tsx                  React root and self-hosted fonts
│       ├── App.tsx                   Context selection, study inputs, findings, export
│       ├── PlanView.tsx              Geographic plan, drawing, vertex editing
│       ├── SceneView.tsx             Lazy 3D scene, context meshes, exact floor plates
│       ├── analysis.worker.ts        Worker entry point into the shared evaluator
│       ├── use-analysis.ts           Request sequencing and worker lifecycle
│       ├── analysis-state.ts         Latest-response reducer
│       ├── storage.ts                Validated per-context local persistence
│       ├── format.ts                 Display-only number formatting
│       ├── styles.css                Responsive product design tokens and layout
│       └── *.test.ts                 Persistence, ordering, real-fixture integration
│
├── packages/
│   ├── domain/src/index.ts           Serializable contracts, units, evidence, sources
│   ├── engine/src/
│   │   ├── index.ts                  Public engine exports
│   │   ├── projection.ts             WGS84 → UTM 47N → local metre frame
│   │   ├── geometry.ts               Validation, offsets, clipping, unions, areas
│   │   ├── road.ts                   Straight-frontage frame and reserve rules
│   │   ├── evaluate.ts               Envelope, candidate search, metrics, findings
│   │   ├── fingerprint.ts            Stable input identity; not a security signature
│   │   ├── test-fixtures.ts           Independent geometric test scenarios
│   │   └── *.test.ts                 Core correctness and geometry regressions
│   └── data/src/
│       ├── index.ts                  Public context and rule exports
│       ├── context.ts                Silom product context registry
│       ├── context.json              Primary normalized OSM snapshot
│       ├── sites/                    Archived normalized context snapshots
│       ├── rules.ts                  Versioned Y.9 reference profile and citations
│       └── context.test.ts           Geometry, identity, attribution, evidence checks
│
├── scripts/data/
│   └── refresh-context.mjs           Explicit acquisition and normalization CLI
├── data/
│   ├── context-source.json           Primary snapshot acquisition/provenance record
│   ├── NOTICE.md                     ODbL attribution and transformation notice
│   ├── sites/                        Preserved metadata/notices for other contexts
│   └── cache/                        Raw Overpass cache; ignored by Git
│
├── tests/e2e/workspace.spec.ts        Browser workflows and recovery checks
├── .github/workflows/check.yml       CI type check, tests, production build
├── docs/
│   ├── BRIEF.md                      User problem, assignment requirements, scope
│   ├── ARCHITECTURE.md               Runtime/data-flow map and design decisions
│   ├── 3D-STACK.md                   Silom renderer/API decision and red-team register
│   ├── STRUCTURE.md                  This map and ownership guide
│   ├── ENGINE.md                     Geometry, constraints, limitations, test contract
│   ├── DATA.md                       Actual snapshots, licensing, refresh commands
│   ├── ROADMAP.md                    Release gates and future product work
│   ├── research/regulations.md       Primary-source readings and unresolved claims
│   └── architecture.html             Interactive architecture map
├── package.json / package-lock.json  Workspace scripts and reproducible dependency set
├── tsconfig.json                    Strict shared TypeScript configuration
├── vitest.config.ts                 Unit and integration test discovery
├── playwright.config.ts             Chromium and managed local test server
├── .nvmrc / .npmrc                   Node 24 and dependency-save policy
├── .gitignore                       Build output, caches, private material
└── AGENTS.md                         Project-specific engineering instructions
```

## Where changes belong

| Change | Entry point | Verification |
| --- | --- | --- |
| New jurisdiction, profile, or citation | `packages/data/src/rules.ts`, domain profile contract | Independent rule examples; retain unknown coverage |
| New region/context | `scripts/data`, `packages/data/src/sites`, context registry | Source manifest, ODbL notice, fixture tests, app scenario tests |
| New geometry operation | `packages/engine/src/geometry.ts` | Invalid/concave/split/collapsed geometry and containment tests |
| New screening condition | `packages/engine/src/evaluate.ts` | Table-driven condition cases and area ledger invariants |
| New user input | Domain `Scenario`, `App.tsx`, `storage.ts` | Runtime validation, persistence migration, browser workflow |
| Rendering change | `PlanView.tsx` or `SceneView.tsx` | Keep rendered plates identical to assessment geometry |
| Request or performance change | Worker, hook, reducer | Ordering, cancellation/lifecycle, latest-input export checks |
| Shared projects or server API | Future service package using the same domain/engine | Authentication, authorization, tenant boundaries, replay tests |

## Publication sections

1. Workspace configuration and domain contracts.
2. Deterministic analysis engine and its tests.
3. Versioned reference rules, real context snapshots, ingestion, and source records.
4. Browser application, interaction tests, and CI.
5. Product architecture, repository guide, and release roadmap.

These are review boundaries in Git history. The complete application is assembled by section 4; the earlier sections are package-level construction checkpoints.
