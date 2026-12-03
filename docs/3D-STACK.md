# Silom 3D stack decision

## Decision

SiteLens will use **Three.js 0.187.0 through React Three Fiber 9.8.2**, with `@react-three/drei` 10.7.9 for camera controls. The renderer is the default Three.js `WebGLRenderer` path. The current dependency set is sufficient for the Silom study and will remain the rendering contract for the first public release.

The application will not add Babylon.js, CesiumJS, MapLibre GL JS, deck.gl, a tile API, or a WebGPU renderer for the current scope. The 3D view is a local metre scene built from the same assessment geometry that the engine measures. The browser has no runtime data API: context snapshots, roads, buildings, fonts, rules, and source records are bundled into the static build.

This decision follows the product constraint rather than library popularity. The study is a bounded roughly one-kilometre Silom context with custom polygonal floor plates, a height-and-setback envelope, and extruded surrounding buildings. It is not a globe, a city-scale tile viewer, or a basemap product.

## Runtime contract

```mermaid
flowchart LR
  Scenario["Serializable Scenario\nEPSG:4326 input"] --> Worker["Web Worker"]
  Worker --> Engine["@sitelens/engine\nEPSG:32647 local metres"]
  Engine --> Assessment["Assessment\nplates · envelope · findings"]
  Assessment --> Plan["PlanView\nSVG editor"]
  Assessment --> Scene["SceneView\nThree.js + R3F"]
  Assessment --> Audit["Checklist · sources · JSON"]
```

- `PlanView` is the authoritative editor and remains available when WebGL is unavailable.
- `SceneView` consumes `Assessment.envelope` and `Scheme.floors`; it never recalculates area, FAR, OSR, setbacks, or height.
- All rendering coordinates are local metres relative to `Scenario.origin`. Stored and exported coordinates remain longitude/latitude in EPSG:4326, with the local projection recorded in the architecture and export metadata.
- Context buildings and roads are visual context. Their heights, widths, access, and legal status remain labeled as source-derived or estimated.
- The 3D canvas is `aria-hidden`; the plan, metrics ledger, findings, and source panel carry the meaning for keyboard and assistive-technology users.

## API-level choices

### Three.js and React Three Fiber

- Use `Canvas` with `frameloop="demand"` and `dpr={[1, 1.5]}`.
- Keep `THREE.WebGLRenderer`; do not pass a custom renderer factory in the first release.
- Keep `OrbitControls` for orbit, zoom, and constrained polar angle.
- Build one merged context geometry and one merged road geometry. Build candidate floor plates from the exact polygons returned by the engine.
- Keep `bevelEnabled: false`, `steps: 1`, and `curveSegments: 1` for predictable geometry and a small GPU workload.
- Keep camera `near` at 1 m and `far` at 3,000 m. The scene is a local metre frame and does not need logarithmic depth.
- Dispose geometry in effects that own that geometry. A plot change must not dispose an unchanged road mesh.
- Handle WebGL context loss and provide a retryable plan-view fallback around the lazy 3D chunk.

### No external 3D API

There is no API key or runtime fetch in the 3D path. A tile service would introduce network availability, attribution, caching, and licensing decisions without improving the feasibility calculation. If a basemap becomes a later requirement, it will be a separate 2D layer and a separate architecture decision; it will not become an implicit dependency of the 3D evaluator.

### Why the alternatives are deferred

| Option | Useful capability | Why it does not fit Silom now |
| --- | --- | --- |
| Babylon.js | Full engine and WebGPU support | Larger runtime for the same scene; no need for its scene graph or material system |
| CesiumJS | Globe, terrain, 3D Tiles, geodetic camera | The product is a local one-kilometre study, not a globe; its default imagery path introduces a service/token dependency |
| MapLibre GL JS | Vector basemap and 2D `fill-extrusion` | Geo-first tile/style model does not express per-floor candidate plates or the current free local-metre camera |
| deck.gl | Data layers and cartesian view | Adds a second layer model for geometry already handled by Three.js; outlines and custom plate identity still need additional layers |
| Three.js WebGPU | Future GPU API and compute | Official Three.js guidance still treats it as experimental; the current demand-driven scene is far below the WebGL budget |

The primary references are the [Three.js WebGPURenderer manual](https://threejs.org/manual/pages/webgpurenderer), [Three.js WebGLRenderer API](https://threejs.org/docs/pages/WebGLRenderer.html), [R3F Canvas API](https://r3f.docs.pmnd.rs/api/canvas), [MapLibre MapOptions](https://maplibre.org/maplibre-gl-js/docs/API/type-aliases/MapOptions/), [deck.gl coordinate systems](https://deck.gl/docs/developer-guide/coordinate-systems), and [Cesium Viewer](https://cesium.com/learn/cesiumjs/ref-doc/Viewer.html).

## Performance budget

The current Silom extract is small enough for an ordinary laptop when geometry is batched. The target is:

- context extrusion and merge under 50 ms after a committed study change;
- no more than one context mesh and one road mesh draw group;
- no more than two candidate schemes plus one merged envelope geometry;
- demand-driven frames while the camera is idle;
- no runtime network dependency for a completed study;
- plan editing and assessment remaining usable if the 3D chunk fails.

The first optimization target is payload and transparent envelope overdraw, not a renderer swap. The default context fixture was duplicated in the package and has been removed from the browser import path. The envelope is merged where possible instead of creating one transparent mesh per floor.

## Red-team decisions

The red-team identified five implementation risks that are addressed in this release path:

1. **Scope drift:** the product registry is Silom/Bang Rak only. Ari remains an archived source fixture, not a selectable or bundled product context.
2. **False legal confidence:** scheme cards use the scheme verdict and unknown findings remain visible when zone, parcel, reserve, access, or omitted legal coverage is not verified.
3. **Road semantics:** OSM road width is a screening estimate, not a legal reserve. Service roads are excluded from the frontage selector. Legal reserve confirmation remains unknown until an authoritative source is supplied.
4. **3D trust:** existing context is not silently removed from the plan or scene. Estimated heights and widths are styled as context, and the selected frontage is explicit.
5. **Static resilience:** asset URLs are base-path aware, the ODbL notice is copied into the published artifact, lazy 3D failures have a plan fallback, and WebGL context loss is surfaced.

The engine remains intentionally conservative around unimplemented legal conditions. The architecture must support a versioned coverage manifest before any future verified rule profile can produce `screening-pass`.

## Manual ownership required before a verified release

The current initialization can continue autonomously with explicit assumptions. A verified Silom release still needs owner-supplied decisions that cannot be inferred from code:

- the exact parcel or study boundary and the authoritative zoning sub-area;
- the official or surveyed public-road reserve, frontage, access, and connectivity evidence;
- whether a published deployment is root-hosted or served below a project subpath, and confirmation of ODbL attribution/legal wording;
- the treatment of the existing buildings overlapping a hypothetical redevelopment study boundary (retain as context, mark for removal, or choose a non-overlapping parcel);
- whether plot holes and arbitrary off-centre plots are required in the first verified release or can remain in the next geometry milestone.

Until those inputs exist, the UI must continue to label the study as an illustrative Silom screening scenario and keep the overall verdict indeterminate.
