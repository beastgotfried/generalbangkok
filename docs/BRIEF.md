# Product brief

SiteLens helps a developer explore a Bangkok plot before commissioning a concept design. The user supplies the plot, location or zone, facing road, and building use. The workspace explains the modeled constraints, shows a three-dimensional envelope following the plot, and compares at least two massing candidates with a traceable checklist.

The assignment requires one Bangkok zone done properly, arbitrary plots drawn on a map, actual surrounding buildings and roads, immediate recomputation when inputs change, and a finished browser experience on an ordinary laptop. The product study area is now fixed to **Silom, Bang Rak**. FAR, open space, setbacks, height, and the sum of floor areas must agree with the drawn result.

The browser 3D layer uses Three.js through React Three Fiber and the default WebGL renderer. It renders local-metre geometry from the shared assessment and has no runtime map or 3D tile API dependency. The plan view and assessment ledger remain the authoritative fallback when WebGL is unavailable.

## Initialization scope

Establish a maintainable workspace, executable geometry and screening engine, versioned domain contracts, reproducible context ingestion, a local analysis UI, correctness tests, and an explicit evidence boundary. The first study region is provisional until the context extract and zone evidence are assessed. A manually selected reference rule profile is not automatic zoning resolution.

## Release gates beyond initialization

- Verify one actual zoning sub-area and every implemented legal condition against primary instruments, with page/clause references.
- Verify road reserve, access conditions, and parcel boundary or retain an indeterminate assessment.
- Complete geometry and road-frontage behavior for all supported shapes, including disconnected feasible regions and holes.
- Demonstrate drawing, live updates, at least two genuinely distinct feasible designs where feasible, and real neighboring context.
- Validate performance and browser behavior, then publish the live application and source repository.
- Prepare the required submission document. The candidate writes the one-pager and personal answers. Preserve the first raw AI sessions privately for later sharing.

The assignment deadline recorded in the existing brief is 2026-12-04 23:51 UTC. Submission and external publication are separate steps from project initialization.
