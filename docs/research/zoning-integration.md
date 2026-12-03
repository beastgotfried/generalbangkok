# Zoning integration: official Bangkok plan data

Progress log for making SiteLens read the published Bangkok comprehensive plan
(ผังเมืองรวมกรุงเทพมหานคร พ.ศ. 2556) for the drawn plot, replacing the
hand-written Y.9 reference numbers as the primary source.

## 2026-12-03: source survey

- The canonical endpoint named in the task brief
  (cityplangis.bangkok.go.th, LanduseMonitor/comprehensiveplan_2556, layer 8)
  is unreachable from this environment: TCP connects, TLS handshake is reset
  by the peer on port 443, and HTTP is refused. Not a code problem; the host
  drops us. The hunter VM is stopped and shares the host NAT, so it does not
  help.
- The official BMA city-planning GIS portal cpudgiportal.bangkok.go.th
  (สำนักการวางผังและพัฒนาเมือง) IS reachable. Its `ข้อมูลผังเมือง_2556`
  MapServer publishes the same 2013 comprehensive plan, WKID 32647, and BaanScope
  cites this portal as its upstream source.
- Layer discovery on that MapServer: layer 0 is
  `แผนผังข้อกำหนดการใช้ประโยชน์ที่ดิน 2556` (land-use polygon layer). Fields:
  LUP_USE, LUP_ZONE, LUP_SUBZONE, LUP_FAR, LUP_OSR, LUP_F_SETBACK,
  LUP_S_SETBACK, LUP_B_SETBACK, LUP_MIN_LOT_LA, LUP_MAX_HEIGHT, plus
  OBJECTID/SHAPE bookkeeping. The refresh script must discover the layer and
  verify these fields at runtime rather than trust a fixed index, because the
  index differs between the two hosts (8 on cityplangis, 0 on cpudgiportal).
- Bbox query (Silom study bbox in EPSG:32647) returned three intersecting
  polygons:
  - พ.5-5 (LUP_USE 2000): FAR 10, OSR 3
  - พ.5-6 (LUP_USE 2000): FAR 10, OSR 3
  - ส.-49 (LUP_USE 6300): FAR 0, OSR 0 (utility/government zone polygon)
  - All setback, minimum-lot, and maximum-height rows are null on these rows,
    so the plan sets no absolute height cap or minimum lot size here.
- Point-in-polygon of the three shipped study presets: all three centroids
  fall in พ.5-6. The dispatch is settled for the study plots: commercial
  family, FAR 10, OSR 3. The hand-written Y.9 residential profile (7:1 / 4.5%)
  does not apply to the Silom study plot; the earlier single-source reading of
  พ.4-5 was one subzone short of the published พ.5-6.
- BaanScope cross-check data: https://baanscope.com/data/city-plan-zoning.json
  is CC BY 4.0, derived from the same BMA ArcGIS services, but it is
  aggregated over their tracked off-plan projects (class x FAR x OSR groups),
  not per-plot polygons. A Silom-level comparison is therefore only possible
  at class+FAR+OSR level: its Commercial rows include far_current 10 with
  osr_current_pct 3, which matches the published พ.5 rows here.

Status at this point: source reachable via the official mirror host, geometry
verified by hand. Next: build the refresh script and the fixture.


## 2026-12-03: implementation done

- scripts/data/refresh-zoning.mjs: discovers the land-use polygon layer per
  endpoint (name regex + LUP_* field verification on the layer descriptor,
  not a fixed index), queries f=geojson in EPSG:32647, clips to the study bbox
  with polygon-clipping, verifies bbox coverage, resolves the three shipped
  presets, runs the BaanScope cross-check, writes
  data/zoning/bang-rak-2556.json + data/sites/bang-rak/zoning-2556.source.json,
  and appends an idempotent zoning section to data/NOTICE.md. Default mode is
  fully offline; --refresh uses the network. The canonical cityplangis host is
  tried first and the cpudgiportal host answers.
- Fixture: 3 clipped features (พ.5-5, พ.5-6, ส.-49), 100.00% bbox coverage,
  10,965 bytes. All three presets resolve to พ.5-6.
- packages/data/src/rules.ts: builds the product profile (bkk-plan-2013-zones)
  from the fixture with status verified, zoneDetermination official-plan, a
  labelled Y.9 fallback, and local-metre zone polygons. The old transcript
  stays as y9ReferenceProfile with the dispute resolution recorded.
- Engine: zone-lookup.ts tests the plot polygon against zone polygons. Single
  zone: applied, evidence verified. Straddle: every touched zone named with
  area, strictest applied (lowest FAR, then highest OSR, then lowest height
  cap), flagged unknown. Within 10 m of an edge: caution flag, zone still
  applied. No coverage: zone unknown + labelled Y.9 fallback. Frame mismatch:
  lookup not attempted, warning emitted. FAR 0 zone: infeasible, no fabricated
  GFA.
- evaluate.ts: effective zone figures feed the FAR/OSR/height config and the
  findings; zone-plan-resolution finding cites the plan service and the
  ministerial regulation; zone-evidence finding states that a plan-data read is
  stronger than an assumed profile.
- Network guarantee: the browser ships the fixture and never calls the
  service. Proven by (a) tests/e2e/zoning.spec.ts recording every request and
  failing on any non-local URL, and (b) a built-bundle grep that finds no
  service call site at all.
- Rerouted tests: rules.test.ts targets y9ReferenceProfile where the Y.9
  transcript was asserted; new official-profile tests added there.
  usable-floor.test.ts keeps the Y.9-calibrated spike regression on the Y.9
  profile because the published FAR 10 legitimately reaches the target. New
  suites: zone-lookup.test.ts, zone-evaluation.test.ts.
- Test count after the change: 172 unit (was 143) and 31 e2e (was 30).
- The app's hardcoded "Reference profile · zone family disputed" small print
  in apps/web/src/App.tsx is out of this agent's ownership and still shows the
  stale dispute; the rule card now reads พ.5, FAR 10x, OSR 3%.
