# Release status and next steps

## Completed in Release 1 (Silom, Bang Rak)

- **Bundled study area and evidence boundary:** Silom / Bang Rak context (`1,642` buildings, `556` roads, `184` land-use areas, `1,879` amenities, ODbL 1.0), BMA 2556 comprehensive plan zone fixture (`พ.5-6`), MRT Blue Line / BTS Silom Line rail alignments, and explicit verified / assumed / enquiry-required physical site constraints.
- **Deterministic geometry and regulatory engine:** Local-metre calculations (`EPSG:32647`), arbitrary concave/irregular plot offsets, per-island `25 m²` usable-plate floor with tower-separation findings, coupled GFA/FAR/OSR/coverage/road-height-plane screening, balanced rounding across plot and floor ledgers, and off-thread Web Worker evaluation with stale-response gating.
- **Interactive browser workspace:** Three-mode visualization (`3D` Orbit, `2D` Plan editor, `Street` Walk on the mapped road graph), zero-overlap 3D mapped land-use ground layer, zero-collision responsive HUD (`320 px` to `1600 px`), 25-step undo/redo, JSON export with plot-area breakdown and zone determination, and offline-safe local persistence.
- **Verification and static edge deployment:** `tsc --noEmit --noUnusedLocals --noUnusedParameters`, `280` Vitest tests across `28` files, `57` Playwright E2E tests across `tests/e2e/`, GitHub Pages CI publish workflow, and Cloudflare Workers Static Assets (`wrangler.jsonc`).

## Focused next steps

- **Cadastral and frontage verification:** Confirm official Department of Lands parcel geometry, legal road reserve widths, and public-road access before relying on modeled checks.
- **Multi-frontage and opening-aware setbacks:** Extend straight single-frontage road height planes to corner plots, curved reserves, and window/balcony opening setbacks.
- **Additional Bangkok zones:** Add verified BMA zone fixtures only after clause-level primary-source verification; keep draft plan rules versioned separately from active law.
