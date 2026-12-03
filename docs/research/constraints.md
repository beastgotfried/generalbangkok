# Physical site constraints: research record

Status: implemented; all rows below ship in the constraint panel.
Date: 2026-12-03.
Owned files: `scripts/data/refresh-constraints.mjs`, `packages/data/src/constraints.ts`,
`packages/data/src/constraints-rail.json`, `apps/web/src/ConstraintPanel.tsx`,
`apps/web/src/App.tsx` (one import and one JSX line), `apps/web/src/styles.css`
(appended block), `tests/e2e/visual.spec.ts` (appended test), `data/NOTICE.md`
(rail supplement section).

## 1. Hard rule

Never invent data. Every constraint is one of:

- read from a real source and cited;
- a documented assumption stated as an assumption with its basis;
- UNKNOWN with the enquiry a developer must make.

The evidence axis (verified / assumed / unknown) is the same one the rest of
the product uses. A test enforces the pairing: verified and assumed entries
must carry at least one cited source, unknown entries must name at least one
enquiry.

## 2. Rail evidence (verified, OpenStreetMap)

The refresh script (`scripts/data/refresh-constraints.mjs`) mirrors
`refresh-context.mjs`: same bbox handling, same endpoint list and retry
behaviour, same 502/504 recovery, same attribution and ODbL records. It caches
the raw Overpass response in `data/cache/` (git-ignored) and writes the
normalized fixture `packages/data/src/constraints-rail.json`, which the app
reads bundled. The browser never calls the network.

Extract record: endpoint maps.mail.ru, OSM timestamp 2026-12-03T16:51:02Z,
query SHA-256 ff9b27ace85cc7d5a3f112aba8ba39b995d8fd17751caff0ed6644e12b195023,
fixture SHA-256 in `data/constraints-source.json`.

What the bbox actually holds (measured from the fixture, not asserted from
memory):

- BTS Silom Line, two mapped track ways, elevated viaduct, layer 3, about
  1,703 m of clipped line inside the bbox (855.1 m and 848.2 m).
- MRT Blue Line, two mapped track ways, tunnel, layers -2 and -3, about
  1,215 m inside the bbox (602.6 m and 612.0 m). OSM contributors tagged one
  of the ways "Approximate".
- Two ventilation-shaft ways inside the bbox.
- Stations: Sam Yan (inside the bbox); Chong Nonsi about 20 m, Sala Daeng
  about 130 m, Saint Louis about 350 m, Si Lom about 430 m, Surasak about
  580 m outside it. The station query pads the bbox by 600 m because a station
  corridor reaches past its own box, and because Sala Daeng and Si Lom sit
  just beyond the edge; each station keeps its computed distance, inside flag,
  and network read from the operator tags (BTSC/BEM) or the network tag.

The panel states the straight-line distance from the study plot to the mapped
MRT Blue Line centreline, computed in EPSG:32647 local metres by the engine's
projector. The sentence says "to the mapped centreline" and "not compliance",
never a corridor reading.

## 3. MRT building-restriction safety zone (assumed)

Cites:

- Ministry of Transport announcement, 30 July 2565 B.E.; Royal Gazette
  vol. 141, special part 232 ง.
- MRTA Act B.E. 2543, sections 37-38.
- MRTA conditions announcement B.E. 2568 (2025),
  https://www.mrta.co.th/en/announce1/32255 (title read from the page itself).

The consequence is stated plainly: a plot inside the corridor is not blocked,
but it acquires a consent step and an impact assessment before anything is
built. Evidence status is ASSUMED, never verified, because the corridor width
could not be verified: the gazetted plan is a 1:50,000 schematic and the
detailed map is only inspectable in person at MRTA headquarters. The panel
therefore refuses to draw a buffer and refuses to derive coverage from the
mapped tunnel distance.

Open verification item: the research record pairs the volume "vol. 141" with
the date "30 July 2565 B.E."; a 2565 date would normally sit in vol. 139. The
reference is shipped exactly as the research delivered it and flagged in this
doc; it has not been re-checked against the printed gazette.

No gazetted BTS zone was found. The BTS entry says so in its own row and
refuses to imply symmetry: the MRT row cites a gazette, the BTS row cites none,
and names the BTSC enquiry instead.

## 4. Ground, subsidence, flood (assumed; citable literature)

Subsoil, from Likitlersuang et al., Soils and Foundations 53(4), 2013
(doi:10.1016/j.sandf.2013.06.003), MRT Blue Line exploration profile:
made ground 0-1 m; soft to medium-stiff clays 1-14 m; stiff to very stiff
clays 14-26 m; first dense sand 26-37 m; very stiff to hard clays 37-45 m;
second dense sand 45-52 m. Teparaksa, "Current practice of piling works in
Bangkok subsoils" adds the practice figures: low-rise pile tips in the first
dense silty sand; high-rise tips deeper, in the second dense sand. These are
city-wide published profiles, stated as assumptions for this site, never as
borehole logs.

Subsidence, from Lorphensri et al. (DGR chapter, Groundwater Environment in
Asian Cities, 2016): recent-period average about 1 cm per year region-wide,
up to 2 cm per year in parts of the surrounding provinces, after a 1980s peak
of 5-10 cm per year in central Bangkok. Phien-wej, Giao and Nutalaya,
Engineering Geology 82(4), 2006 (doi:10.1016/j.enggeo.2005.10.004), is the
second anchor.

Flood: Panya Consultants for the World Bank (2009), Climate Change Impact and
Adaptation Study for Bangkok Metropolitan Region, puts the basin at about
1-2 m above mean sea level on average, with spots lowered to sea level by
subsidence. The 2011 flood history is the World Bank rapid assessment (2012).
The row asks for a site survey and the BMA drainage requirements for the
street.

## 5. Unknown, with the named enquiries

- Buried utilities: MEA electricity, MWA water, BMA drainage, telecom ducts.
  None is open data. One enquiry per utility, plus the BMA unified utility
  enquiry front door: https://bma-utility.bangkok.go.th/. The model refuses
  to approximate a single line. This is the honest answer: the ground under
  the plot is unexamined until the networks answer.
- Ground readings for this plot: public borehole logs with readings are
  unavailable; the enquiry is a commissioned site investigation by a licensed
  geotechnical engineer. The foundation note inherits this limit.
- Empty-snapshot fallback: if the rail fixture held nothing, the rail rows
  become unknown and name the MRTA and BTSC enquiries. Tested.

## 6. Foundation-plausibility note

Driven by the requested storey count, threshold at 8 storeys (the product
floor heights make 8 storeys straddle the Thai 23 m high-rise break; the
default of 7 deliberately sits below it). At 7 storeys the note keeps the
cautious low reading: soft clay about 14 m, low-rise practice piles into the
first dense sand. At and above 8 storeys it states the soft-clay depth and
that piles must reach a dense sand stratum, with high-rise tips deeper in
published practice. Both readings carry the same consequence sentence:
an assumption about central Bangkok from cited literature, not a measurement
of this plot, not a geotechnical clearance. Tested at 7 and at 100 storeys.

## 7. Attribution

The rail fixture is a Derivative Database under ODbL 1.0. `data/NOTICE.md`
gains a marked rail-supplement section written by the refresh script, with the
extract record, hashes, and the documented changes (clipping, station pad,
dropped unnamed nodes). The panel and fixture attribute
© OpenStreetMap contributors.

## 8. Verification

- npm run check: 170 unit tests and the production build pass (was 143).
- Playwright visual suite: 31 tests pass (was 30).
- Panel screenshot artifact: .artifacts/constraints-panel.png (git-ignored).
