# SiteLens project instructions

- Product: a Bangkok site-feasibility workspace. Read `docs/BRIEF.md` and `docs/ARCHITECTURE.md` before changing scope.
- Research goes to delegated workers. The main agent integrates compact evidence and owns product decisions. Requested worker: Pi / `openrouter/deepseek/deepseek-v4.1-flash-1017`, thinking `max`. Do not silently substitute models.
- Keep `packages/domain` free of runtime and UI dependencies. `packages/engine` owns every area calculation and screening finding. The UI displays assessment output.
- GeoJSON/storage coordinates are longitude, latitude (EPSG:4326). Calculation coordinates are local metres, derived from EPSG:32647. Never calculate area in degrees or Web Mercator.
- Unknown or assumed zone, parcel, road, or rule evidence must remain visible. Passing modeled numeric checks does not imply planning approval.
- Do not invent cadastral boundaries, legal provisions, OSM IDs, source timestamps, or licenses. Synthetic study geometry must say so.
- Keep regulatory releases and source records versioned. Draft rules never become active through a UI default.
- All research must distinguish an observation from an inference. Conflicting agent reports are unresolved until source verification.
- Meaningful checks: geometry containment, area ledger, concave/invalid/collapsed polygons, deterministic evaluation, OSR denominator, and stale-worker-response handling.
- Use `npm run check` before handoff. Do not commit credentials, private assignment responses, or raw transcripts. Do not publish or submit the application during initialization.
- Postman CLI is available for API engineering when an API is introduced.
