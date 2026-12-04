# SiteLens

SiteLens is a Bangkok Silom site-feasibility workspace. It turns a drawn plot, a facing road and a building program into a 3D envelope, two massing concepts and a source-linked checklist.

**Live demo:** https://sitelens.wadehraankush.workers.dev/ (mirror: https://beastgotfried.github.io/generalbangkok/)

## Quick start

Use Node.js 24 LTS (`.nvmrc`).

```sh
npm install
npm run dev        # http://127.0.0.1:5173
npm run check      # type check, unit tests, production build
npm run deploy:cf  # deploy static dist/ to Cloudflare Workers (wrangler.jsonc)
```

Context data is bundled. The app makes no runtime Overpass request, and saved studies stay in browser local storage.

## Product showcase

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/showcase-3d.png" width="420" alt="3D orbit view: 14-storey stepped office massing on a conflict-free Si Lom Road parcel with ice-blue height envelope, mapped land use and concept comparison cards" />
      <br />
      <sub><strong>3D orbit.</strong> 14-storey stepped office massing on an unobstructed Si Lom Road plot with ice-blue height envelope, mapped land use and concept comparison.</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/showcase-plan.png" width="420" alt="Plan editor: editable plot polygon, facing road, setbacks, floor plates and scale bar over Silom context" />
      <br />
      <sub><strong>Plan.</strong> Editable plot polygon, facing-road highlight, setbacks, floor plates and a scale bar.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/showcase-street.png" width="420" alt="Street walk: the proposed massing at eye level beside a mapped Silom road" />
      <br />
      <sub><strong>Street walk.</strong> First-person walk on the mapped road graph, with the proposal at eye level.</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/assets/showcase-site.png" width="420" alt="Site intelligence: enlarged Silom land-use region picker beside surroundings character shares and walking access" />
      <br />
      <sub><strong>Site &amp; area picker.</strong> Enlarged Silom land-use map with named region teleport, surroundings shares and walking access.</sub>
    </td>
  </tr>
</table>

## Tech stack

| Layer | Stack |
| --- | --- |
| Frontend and 3D | React 19 · TypeScript · Vite 8 · Three.js · React Three Fiber · Drei |
| Geometry and engine | `@sitelens/domain` pure types · `@sitelens/engine` deterministic Web Worker evaluation · `clipper-lib` · `polygon-clipping` · `proj4` (EPSG:4326 → EPSG:32647 local metres) |
| Verification | Vitest unit and integration tests · Playwright end-to-end tests |

## Data and evidence sources

| Data | Detail |
| --- | --- |
| OpenStreetMap, Silom / Bang Rak | 1,642 buildings · 556 roads · 184 land-use areas · 1,879 amenity points. ODbL 1.0. See [data/NOTICE.md](data/NOTICE.md). |
| BMA 2556 comprehensive plan | Land-use zone fixture clipped to the Silom bbox (`data/zoning/bang-rak-2556.json`), EPSG:32647. BMA plan service extract; no licence statement found on the service. |
| Rail constraints | MRT Blue Line and BTS Silom Line alignments, ventilation shafts and stations from OpenStreetMap (`packages/data/src/constraints-rail.json`), ODbL 1.0. |
| Ground and utilities | Published Bangkok subsoil, groundwater and flood studies, plus named utility and authority enquiries in the Site tab. |

© OpenStreetMap contributors.

Screening only: the boundaries are illustrative and the numbers are modeled checks. This is not a cadastral survey and not legal planning approval.

## Workspace and checks

| Path | Role |
| --- | --- |
| `apps/web` | React workspace, Plan editor, 3D and Street views, worker client |
| `packages/domain` | Serializable types, units, evidence and source references |
| `packages/engine` | Projection, geometry, envelopes, concepts and findings |
| `packages/data` | Versioned Silom context, zone fixture, rail and constraint records |

```sh
npm run check      # type check, unit tests, production build
npm run test:e2e   # Playwright Chromium (npx playwright install chromium once)
```

More detail: [brief](docs/BRIEF.md), [architecture](docs/ARCHITECTURE.md), [engine](docs/ENGINE.md), [data provenance](docs/DATA.md).
