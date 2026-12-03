import type { Evidence, LonLat } from '@sitelens/domain';
import railFixtureJson from './constraints-rail.json';

/**
 * Physical site constraints: what the ground, the rail corridors and the
 * buried networks do to a scheme, beside what the planning rules permit.
 *
 * The hard rule of this model: every constraint is read from a named source,
 * stated as a documented assumption with its basis, or marked unknown with the
 * enquiry a developer must make. Nothing here is invented. The evidence axis
 * is the same three values the rest of the product uses.
 */

export type ConstraintStatus = Evidence;

export interface ConstraintSupport {
  kind: 'source' | 'enquiry';
  id: string;
  title: string;
  url?: string;
  publisher: string;
  note?: string;
}

export interface PhysicalConstraint {
  id: string;
  name: string;
  status: ConstraintStatus;
  /** Plain-English statement of the constraint as it stands for this study. */
  statement: string;
  /** What the constraint means for the study: a step, a risk, or an enquiry. */
  consequence: string;
  /** Cited source, or the named enquiry required; mandates the status. */
  support: ConstraintSupport[];
}

export interface FoundationNote {
  name: string;
  status: 'assumed';
  statement: string;
  consequence: string;
  support: ConstraintSupport[];
  targetFloors: number;
  approxHeightM: number;
}

export interface LocalPoint {
  x: number;
  y: number;
}

export interface RailFixtureLine {
  id: string;
  line: LonLat[];
  lengthM: number;
  railway?: string;
  name?: string;
  network?: string;
  operator?: string;
  ref?: string;
  tunnel?: string;
  bridge?: string;
  layer?: string;
  note?: string;
}

export interface RailFixtureShaft {
  id: string;
  name?: string;
  fullyInsideBbox: boolean;
}

export interface RailFixtureStation {
  id: string;
  lonLat: LonLat;
  insideBbox: boolean;
  distanceToBboxM: number;
  name?: string;
  network?: string;
  ref?: string;
  operator?: string;
}

export interface RailFixture {
  schemaVersion: 1;
  site: { slug: string; id: string; name: string; district: string };
  origin: LonLat;
  bbox: readonly [number, number, number, number];
  stationPadM: number;
  lines: RailFixtureLine[];
  shafts: RailFixtureShaft[];
  stations: RailFixtureStation[];
  sources: {
    id: string;
    title: string;
    url?: string;
    publisher: string;
    license?: string;
    retrievedAt?: string;
    note?: string;
  }[];
  attribution: string;
  dataTimestamp: string;
}

const railFixture = railFixtureJson as unknown as RailFixture;

/* Literature and institutional records. Each entry below cites these by id;
   a constraint without one of them would be an undocumented claim. */

const supportGazette = (): ConstraintSupport => ({
  kind: 'source',
  id: 'mrt-zone-gazette-2565',
  title:
    'Ministry of Transport announcement, building-restriction safety zone along the MRT network (กำหนดเขตปลอดภัยระบบรถไฟฟ้า). Gazette volume and part UNVERIFIED: the reference carried into this build pairs volume 141 with B.E. 2565, and B.E. 2565 publications sit in volume 139, so the pairing is self-inconsistent and the specific announcement could not be located. Verify at ratchakitcha.soc.go.th or against the MRTA announcement index before relying on it.',
  publisher: 'Royal Thai Government Gazette (ราชกิจจานุเบกษา)',
  note:
    'Read through SiteLens research. The corridor width could not be verified: the gazetted plan is a 1:50,000 schematic and the detailed plan is only inspectable in person at MRTA headquarters. The gazette volume and the B.E. date come from the research record and have not been re-checked against the printed gazette.',
});

const supportMrtaConditions = (): ConstraintSupport => ({
  kind: 'source',
  id: 'mrta-conditions-2568',
  title:
    'MRTA announcement: conditions for constructing, altering or demolishing buildings inside the railway safety zone that affect the MRT Chaloem Ratchamongkhon Line underground structures, B.E. 2568 (2025)',
  url: 'https://www.mrta.co.th/en/announce1/32255',
  publisher: 'Mass Rapid Transit Authority of Thailand (การรถไฟฟ้าขนส่งมวลชนแห่งประเทศไทย)',
  note: 'The working-level conditions a building inside the safety zone must satisfy.',
});

const enquiryMrtaZone = (): ConstraintSupport => ({
  kind: 'enquiry',
  id: 'mrta-zone-confirmation',
  title: 'MRTA: written confirmation of the safety-zone boundary at this plot',
  publisher: 'Mass Rapid Transit Authority of Thailand (การรถไฟฟ้าขนส่งมวลชนแห่งประเทศไทย)',
  note:
    'The gazetted corridor width is not published at usable resolution; apply for the zone boundary and the conditions (consent plus impact check) before foundation design.',
});

const supportSubsoilLikitlersuang = (): ConstraintSupport => ({
  kind: 'source',
  id: 'subsoil-likitlersuang-2013',
  title: 'Small strain stiffness and stiffness degradation curve of Bangkok Clays',
  url: 'https://doi.org/10.1016/j.sandf.2013.06.003',
  publisher: 'Likitlersuang, Teachavorasinskun, Surarak, Oh and Balasubramaniam; Soils and Foundations 53(4), 2013',
  note:
    'Subsoil profile from MRT Blue Line exploration: made ground 0-1 m; soft to medium-stiff clays 1-14 m; stiff to very stiff clays 14-26 m; first dense sand 26-37 m; very stiff to hard clays 37-45 m; second dense sand 45-52 m.',
});

const supportPilingTeparaksa = (): ConstraintSupport => ({
  kind: 'source',
  id: 'piling-teparaksa',
  title: 'Current practice of piling works in Bangkok subsoils',
  url:
    'https://www.press-in.org/_upload/files/Newsletter/topics/special%20contribution/Special%20Cotribution%20from%20Thailand.pdf',
  publisher: 'Wanchai Teparaksa, Chulalongkorn University; Press-in Engineering newsletter',
  note:
    'Low-rise piles tip in the first dense silty sand; high-rise pile tips go deeper, into the second dense sand layer.',
});

const supportSubsidenceDgr = (): ConstraintSupport => ({
  kind: 'source',
  id: 'subsidence-dgr-chapter',
  title: 'Groundwater Environment in Bangkok and the Surrounding Vicinity, Thailand (chapter 11)',
  url:
    'https://community.connective-cities.net/system/files/2022-05/Groundwater%20Environment%20in%20Bangkok%20and%20the%20Surrounding%20Vicinity%2C%20Thailand.pdf',
  publisher: 'Lorphensri, Nettasana and Ladawadee, Department of Groundwater Resources; Groundwater Environment in Asian Cities, 2016',
  note:
    'Recent-period average subsidence about 1 cm per year across the area, up to 2 cm per year in parts of the surrounding provinces; early 1980s peak 5-10 cm per year in central Bangkok.',
});

const supportSubsidencePhienwej = (): ConstraintSupport => ({
  kind: 'source',
  id: 'subsidence-phienwej-2006',
  title: 'Land subsidence in Bangkok, Thailand',
  url: 'https://doi.org/10.1016/j.enggeo.2005.10.004',
  publisher: 'Phien-wej, Giao and Nutalaya; Engineering Geology 82(4), 2006',
  note:
    'Documents the subsidence history and its consequences for flood risk and foundation problems in Bangkok; early 1980s peak rate about 120 mm per year.',
});

const supportElevationPanya = (): ConstraintSupport => ({
  kind: 'source',
  id: 'flood-elevation-panya-2009',
  title: 'Climate Change Impact and Adaptation Study for Bangkok Metropolitan Region: Final Report',
  url:
    'https://documents1.worldbank.org/curated/en/834261468025503285/pdf/508980ESW0v10P1pt1bangkok1report111.pdf',
  publisher: 'Panya Consultants for the World Bank, 2009',
  note:
    'The basin is flat at an average elevation of about 1-2 m above mean sea level, with certain spots lowered to sea level by land subsidence.',
});

const supportFlood2011 = (): ConstraintSupport => ({
  kind: 'source',
  id: 'flood-2011-rapid-assessment',
  title: 'Thai Flood 2011: Rapid Assessment for Resilient Recovery and Reconstruction Planning',
  url:
    'https://documents1.worldbank.org/curated/en/262141468118140200/pdf/698220WP0v20P10se0Only060Box370022B.pdf',
  publisher: 'World Bank, 2012',
  note: 'The 2011 floods affected 66 of 77 provinces and ran from July into December 2011.',
});

const enquiryBoreholes = (): ConstraintSupport => ({
  kind: 'enquiry',
  id: 'boreholes-on-plot',
  title: 'Site investigation: boreholes on the plot to the design depth',
  publisher: 'Licensed geotechnical engineer (Thailand)',
  note:
    'No public borehole log with readings was found for an individual Bangkok plot. Commission the investigation before foundation design; nothing in this model replaces it.',
});

const enquiryBtcs = (): ConstraintSupport => ({
  kind: 'enquiry',
  id: 'btcs-clearing-conditions',
  title: 'BTSC: clearance conditions for work beside the BTS viaduct',
  publisher: 'Bangkok Mass Transit System Public Company Limited (BTSC)',
  note:
    'Research found no gazetted building-restriction zone for the BTS equivalent to the MRT one; the operator sets the practical conditions for cranes, hoardings and oversail.',
});

const enquiryMrtaPlans = (): ConstraintSupport => ({
  kind: 'enquiry',
  id: 'mrta-infrastructure-plans',
  title: 'MRTA: infrastructure plans and wayleave for the MRT corridor',
  publisher: 'Mass Rapid Transit Authority of Thailand (การรถไฟฟ้าขนส่งมวลชนแห่งประเทศไทย)',
  note: 'Use when the mapped alignment or the zone boundary is unavailable or unreadable.',
});

/** The fixture source record, built per snapshot so the date stays true. */
function supportFixture(fixture: RailFixture): ConstraintSupport {
  const source = fixture.sources.find((candidate) => candidate.id === 'osm-overpass-rail');
  return {
    kind: 'source',
    id: 'osm-rail-fixture',
    title: source?.title ?? 'OpenStreetMap rail extract fixture',
    url: 'https://www.openstreetmap.org/copyright',
    publisher: 'OpenStreetMap contributors',
    note: `Snapshot of ${fixture.dataTimestamp.slice(0, 10)}; rail lines clipped to the study bbox, stations recorded with their distance to the bbox. Mapped alignments are volunteer geometry, not a survey and not a legal corridor boundary.`,
  };
}

function supportMrtaZoneEntitlement(): ConstraintSupport {
  return {
    kind: 'source',
    id: 'mrta-act-2543',
    title: 'Mass Rapid Transit Authority of Thailand Act B.E. 2543 (2000), sections 37-38',
    publisher: 'Royal Thai Government Gazette (ราชกิจจานุเบกษา)',
    note:
      'Sections 37-38 ground the consent step and the impact check for building inside the zone. Referenced through SiteLens research; the section text has not been re-read from the printed act.',
  };
}

/* Geometry: the only number the panel derives, a straight-line distance from
   the study plot to the mapped rail centreline. Measured in EPSG:32647 local
   metres by the caller's projector, never in degrees. */

function orientation(a: LocalPoint, b: LocalPoint, c: LocalPoint): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segmentsIntersect(a: LocalPoint, b: LocalPoint, c: LocalPoint, d: LocalPoint): boolean {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0));
}

function pointSegmentDistance(point: LocalPoint, a: LocalPoint, b: LocalPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

function segmentSegmentDistance(a: LocalPoint, b: LocalPoint, c: LocalPoint, d: LocalPoint): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(
    pointSegmentDistance(a, c, d),
    pointSegmentDistance(b, c, d),
    pointSegmentDistance(c, a, b),
    pointSegmentDistance(d, a, b),
  );
}

/**
 * Minimum straight-line distance from the plot boundary to any rail polyline,
 * in local metres. The plot is treated as closed, so the last vertex connects
 * to the first. Returns null when there is no line to measure against.
 */
export function railDistanceMetres(
  plotLocal: readonly LocalPoint[],
  railLocals: readonly (readonly LocalPoint[])[],
): number | null {
  const plotEdges: [LocalPoint, LocalPoint][] = [];
  for (let index = 0; index < plotLocal.length; index += 1) {
    const a = plotLocal[index];
    const b = plotLocal[(index + 1) % plotLocal.length];
    if (a && b) plotEdges.push([a, b]);
  }
  let best: number | null = null;
  for (const rail of railLocals) {
    for (let index = 0; index < rail.length - 1; index += 1) {
      const a = rail[index];
      const b = rail[index + 1];
      if (!a || !b) continue;
      for (const [c, d] of plotEdges) {
        const distance = segmentSegmentDistance(a, b, c, d);
        if (best === null || distance < best) best = distance;
      }
    }
  }
  return best;
}

/* Rail entries built from the fixture, so the panel can only claim what the
   snapshot actually holds. */

type LineKind = 'elevated' | 'tunnel';

function lineKind(line: RailFixtureLine): LineKind {
  if (line.tunnel === 'yes') return 'tunnel';
  if (line.bridge !== undefined || Number(line.layer) > 0) return 'elevated';
  return 'tunnel';
}

interface AlignmentGroup {
  key: string;
  name: string;
  kind: LineKind;
  lengthM: number;
  tracks: number;
  layers: string[];
  approximateNote: boolean;
  lines: RailFixtureLine[];
}

function groupAlignments(fixture: RailFixture): AlignmentGroup[] {
  const groups = new Map<string, AlignmentGroup>();
  for (const line of fixture.lines) {
    const kind = lineKind(line);
    const name = line.name ?? line.railway ?? 'rail';
    const key = `${kind}:${name}`;
    const existing = groups.get(key);
    if (existing) {
      existing.lengthM += line.lengthM;
      existing.tracks += 1;
      if (line.layer !== undefined && !existing.layers.includes(line.layer)) existing.layers.push(line.layer);
      if (line.note !== undefined) existing.approximateNote = true;
      existing.lines.push(line);
    } else {
      groups.set(key, {
        key,
        name,
        kind,
        lengthM: line.lengthM,
        tracks: 1,
        layers: line.layer !== undefined ? [line.layer] : [],
        approximateNote: line.note !== undefined,
        lines: [line],
      });
    }
  }
  return [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
}

const metresText = (metres: number) => Math.round(metres).toLocaleString('en-US');

function positionText(station: RailFixtureStation): string {
  if (station.insideBbox) return 'inside the study bbox';
  return `about ${metresText(station.distanceToBboxM)} m outside the study bbox`;
}

/**
 * The observed network of a station. OSM stations from this snapshot carry no
 * consistent network tag, but the operator names are explicit: the two strings
 * below are the Thai names of BTSC (BTS) and BEM (MRT) as they appear in the
 * fixture. Anything else stays unclassified rather than guessed.
 */
function networkOf(station: RailFixtureStation): string | null {
  if (station.network) return station.network;
  const operator = station.operator ?? '';
  if (operator.includes('ระบบขนส่งมวลชนกรุงเทพ')) return 'BTS';
  if (operator.includes('ทางด่วนและรถไฟฟ้ากรุงเทพ')) return 'MRT';
  return null;
}

function stationLabel(station: RailFixtureStation): string {
  const name = station.name ?? 'Unnamed station';
  const network = networkOf(station);
  const line = network ? `${network} station` : 'rail station';
  const ref = station.ref ? ` ${station.ref}` : '';
  return `${name} (${line}${ref}, ${positionText(station)})`;
}

function stationOperatorEnquiries(fixture: RailFixture): ConstraintSupport[] {
  const networks = new Set(fixture.stations.map(networkOf).filter((value): value is string => value !== null));
  const enquiries: ConstraintSupport[] = [];
  if (networks.has('MRT')) {
    enquiries.push({
      kind: 'enquiry',
      id: 'mrta-station-clearances',
      title: 'MRTA: structural clearances near the MRT stations listed above',
      publisher: 'Mass Rapid Transit Authority of Thailand (การรถไฟฟ้าขนส่งมวลชนแห่งประเทศไทย)',
      note: 'Station corridors reach beyond the platform box: entrances, ventilation structures, crowd-management space.',
    });
  }
  if (networks.has('BTS')) {
    enquiries.push({
      kind: 'enquiry',
      id: 'btcs-station-clearances',
      title: 'BTSC: structural clearances near the BTS stations listed above',
      publisher: 'Bangkok Mass Transit System Public Company Limited (BTSC)',
      note: 'Station corridors reach beyond the platform box: entrances, viaduct columns, crowd-management space.',
    });
  }
  return enquiries;
}

function railAlignmentEntry(fixture: RailFixture, group: AlignmentGroup): PhysicalConstraint {
  const isMrt = group.kind === 'tunnel';
  const layers = group.layers.length ? ` (mapped layer${group.layers.length > 1 ? 's' : ''} ${group.layers.join(' and ')})` : '';
  const approximate = group.approximateNote ? ' OSM contributors tagged part of these ways approximate.' : '';
  if (isMrt) {
    const shafts = fixture.shafts.length;
    return {
      id: 'rail-alignment-mrt-blue-line',
      name: 'MRT tunnel under the study area',
      status: 'verified',
      statement:
        `OpenStreetMap maps about ${metresText(group.lengthM)} m of the ${group.name} through the study bbox in tunnel${layers}, with ${group.tracks} mapped track way${group.tracks === 1 ? '' : 's'}` +
        `${shafts > 0 ? ` and ${shafts} mapped ventilation-shaft building${shafts === 1 ? '' : 's'} near the route` : ''}.${approximate}`,
      consequence:
        'A mapped tunnel under the study area makes the MRT safety zone the deciding question for any foundation nearby. The mapped centreline is volunteer geometry, not a survey, and is not the gazetted corridor boundary.',
      support: [supportFixture(fixture), supportGazette(), supportMrtaConditions()],
    };
  }
  return {
    id: 'rail-alignment-bts-silom-line',
    name: 'BTS viaduct over the study area',
    status: 'verified',
    statement: `OpenStreetMap maps about ${metresText(group.lengthM)} m of the ${group.name} through the study bbox on an elevated viaduct${layers}, with ${group.tracks} mapped track way${group.tracks === 1 ? '' : 's'}.`,
    consequence:
      'An elevated rail over the study area constrains cranes, hoardings and oversail, and any use of the air space beside it. Research found no gazetted building-restriction zone for the BTS equivalent to the MRT one, so this entry makes no zone claim; the MRT entry above cites a gazette and this one cannot.',
    support: [supportFixture(fixture), enquiryBtcs()],
  };
}

function distanceEntry(fixture: RailFixture, plot: LonLat[], origin: LonLat, toLocal: ConstraintInput['toLocal']): PhysicalConstraint {
  const tunnelLines = fixture.lines.filter((line) => lineKind(line) === 'tunnel');
  const railLocals = tunnelLines.map((line) => line.line.map((point) => toLocal(point, origin)));
  const plotLocal = plot.map((point) => toLocal(point, origin));
  const distance = railDistanceMetres(plotLocal, railLocals);
  if (distance === null) {
    return {
      id: 'mrt-centreline-distance',
      name: 'Distance from this plot to the mapped MRT alignment',
      status: 'unknown',
      statement:
        'No mapped MRT centreline lies inside the rail fixture for this site snapshot, so no distance can be stated from open data.',
      consequence:
        'Treat the underground rail question as unexamined: ask MRTA for infrastructure plans and the safety-zone boundary rather than trusting an absence here.',
      support: [enquiryMrtaPlans(), supportGazette()],
    };
  }
  return {
    id: 'mrt-centreline-distance',
    name: 'Distance from this plot to the mapped MRT alignment',
    status: 'verified',
    statement: `This study plot stands about ${metresText(distance)} m from the mapped MRT Blue Line centreline, straight line to the MRT ways mapped inside the study bbox (EPSG:32647 local metres).`,
    consequence:
      'Read this number as measured proximity, not compliance: coverage by the MRT safety zone is not derived from it, and the gazetted corridor width is not published at usable resolution. That decision belongs to the MRTA enquiry in the zone entry.',
    support: [supportFixture(fixture), supportGazette(), enquiryMrtaZone()],
  };
}

function stationsEntry(fixture: RailFixture): PhysicalConstraint {
  if (!fixture.stations.length) {
    return {
      id: 'rail-stations',
      name: 'Rail stations serving the study area',
      status: 'unknown',
      statement: 'No rail stations are recorded in the rail fixture for this site snapshot.',
      consequence:
        'Treat station proximity as unexamined and ask the operators: MRTA for MRT, BTSC for BTS.',
      support: [enquiryMrtaPlans(), enquiryBtcs()],
    };
  }
  return {
    id: 'rail-stations',
    name: 'Rail stations serving the study area',
    status: 'verified',
    statement: `OpenStreetMap maps ${fixture.stations.length} rail stations relevant to the study: ${fixture.stations
      .map(stationLabel)
      .join('; ')}.`,
    consequence:
      'Station boxes come with entrances, ventilation structures and crowd-management corridors that reach beyond the platform; confirm structural clearances before building near any of them.',
    support: [supportFixture(fixture), ...stationOperatorEnquiries(fixture)],
  };
}

function mrtZoneEntry(): PhysicalConstraint {
  return {
    id: 'mrt-building-restriction-zone',
    name: 'MRT building-restriction safety zone',
    status: 'assumed',
    statement:
      'A building-restriction safety zone runs along the MRT network, announced by the Ministry of Transport under sections 37-38 of the MRTA Act B.E. 2543, with MRTA setting the working conditions. Building inside the zone needs MRTA consent plus an impact check; the zone is a consent step, not a ban. The exact gazette volume and part for the announcement are not confirmed in this build and are marked so in the source record: confirm the citation, and the corridor, with MRTA.',
    consequence:
      'A plot near the MRT acquires a consent step and an impact assessment before anything is built - the kind of fact a developer should learn in screening, not in month four. Whether this plot falls inside is kept an assumption: the gazetted plan is a 1:50,000 schematic, the detailed plan is only inspectable in person at MRTA headquarters, and no corridor width is published at usable resolution. Confirm coverage with MRTA; do not read the mapped tunnel distance below as the zone.',
    support: [supportGazette(), supportMrtaZoneEntitlement(), supportMrtaConditions(), enquiryMrtaZone()],
  };
}

function subsoilProfileEntry(): PhysicalConstraint {
  return {
    id: 'subsoil-profile',
    name: 'Subsoil under central Bangkok',
    status: 'assumed',
    statement:
      'Published Bangkok stratigraphy: made ground 0-1 m; soft to medium-stiff clays to about 14 m (the soft marine clay); stiff to very stiff clays to about 26 m; first dense sand at about 26-37 m; very stiff to hard clays to about 45 m; second dense sand at about 45-52 m. Piles must reach a dense sand stratum.',
    consequence:
      'City-wide published stratigraphy applied to this site as an assumption, not a reading of this plot. It is not a borehole log, and no public borehole readings for an individual Bangkok plot were found.',
    support: [supportSubsoilLikitlersuang(), supportPilingTeparaksa(), enquiryBoreholes()],
  };
}

function landSubsidenceEntry(): PhysicalConstraint {
  return {
    id: 'land-subsidence',
    name: 'City-wide land subsidence',
    status: 'assumed',
    statement:
      'Groundwater-driven subsidence: published recent-period figures put the regional average at about 1 cm per year, with parts of the surrounding provinces still at 2 cm per year after a 1980s peak of 5-10 cm per year in central Bangkok.',
    consequence:
      'A city-wide figure, not a yardstick for this plot. Ground levels, road levels and drainage inverts must be designed against a survey of this site, not against this statement.',
    support: [supportSubsidenceDgr(), supportSubsidencePhienwej()],
  };
}

function floodExposureEntry(): PhysicalConstraint {
  return {
    id: 'flood-exposure',
    name: 'Flood exposure and site level',
    status: 'assumed',
    statement:
      'Bangkok sits on flat delta land that averages about 1-2 m above mean sea level, with some spots lowered to sea level by subsidence. Flood history is real: the 2011 floods affected 66 of 77 provinces and ran from July into December.',
    consequence:
      'A city-level elevation band, not a survey of this plot. Set finished floor levels from a survey of this site and the BMA drainage requirements for the street, not from this figure.',
    support: [
      supportElevationPanya(),
      supportFlood2011(),
      {
        kind: 'enquiry',
        id: 'bma-drainage-requirements',
        title: 'BMA Drainage and Sewerage Department: flood-protection and drainage requirements for the street',
        publisher: 'Bangkok Metropolitan Administration (กรุงเทพมหานคร)',
        note: 'Confirm the required finished floor level and drainage connection for this land.',
      },
    ],
  };
}

/*
 * The ground in the 3D and plan views is one flat plane at a single level.
 * That is a modelling choice, and until it was written down it was an
 * invisible one: a reader saw a flat site and had no way to tell a measured
 * surface from an assumed one. Stating it is the whole point of this entry.
 *
 * No elevation model is carried, and adding one would not improve the answer
 * here. Open DEM coverage for Bangkok is 30 m-posting with vertical error of
 * several metres, over a delta that is flat to within a metre or two across
 * the whole district; a surface sampled from it would move the drawing by
 * less than its own error bar while looking like a measurement. What governs
 * foundations on this ground is the subsoil entry above, not the surface.
 */
function groundElevationEntry(): PhysicalConstraint {
  return {
    id: 'ground-elevation',
    name: 'Ground surface and site levels',
    status: 'assumed',
    statement:
      'This model draws the ground as one flat plane at a single level across the whole study area. No terrain model, contour set or slope is carried, and no elevation is read for this plot. The assumption rests on the published city-level figure: the basin is flat at an average of about 1-2 m above mean sea level, with spots lowered to sea level by subsidence.',
    consequence:
      'Every level in this model is relative: storey elevations are measured up from an assumed ground of zero, not from a datum. Nothing here establishes the existing surface level, a fall across the plot, a cut-and-fill quantity, or a level difference to the street. A topographic survey sets those, and the finished floor level also answers to the flood and drainage entries above.',
    support: [
      supportElevationPanya(),
      {
        kind: 'enquiry',
        id: 'topographic-survey',
        title: 'Topographic survey of the plot, levelled to a national datum',
        publisher: 'Licensed surveyor (Thailand)',
        note:
          'Establishes existing ground levels, the fall across the plot and the level difference to the street. This model assumes a flat plane in place of all three.',
      },
    ],
  };
}

function buriedUtilitiesEntry(): PhysicalConstraint {
  return {
    id: 'buried-utilities',
    name: 'Buried services under and beside the plot',
    status: 'unknown',
    statement:
      'Electricity lines (MEA), water mains (MWA), drains (BMA) and telecom ducts may run under or beside this plot. None of these networks is open data, so this model refuses to guess where any line runs.',
    consequence:
      'This is an enquiry per utility, not a drawing. Until each network answers, treat the ground under the plot as unexamined. The BMA unified utility enquiry below is the single front door for the requests.',
    support: [
      {
        kind: 'enquiry',
        id: 'utility-enquiry-electricity',
        title: 'Metropolitan Electricity Authority (MEA): underground electricity lines and wayleaves',
        publisher: 'Metropolitan Electricity Authority (การไฟฟ้านครหลวง)',
      },
      {
        kind: 'enquiry',
        id: 'utility-enquiry-water',
        title: 'Metropolitan Waterworks Authority (MWA): water mains and connections',
        publisher: 'Metropolitan Waterworks Authority (การประปานครหลวง)',
      },
      {
        kind: 'enquiry',
        id: 'utility-enquiry-drainage',
        title: 'BMA Drainage and Sewerage Department: drains and flood-protection assets',
        publisher: 'Bangkok Metropolitan Administration (กรุงเทพมหานคร)',
      },
      {
        kind: 'enquiry',
        id: 'utility-enquiry-telecom',
        title: 'Telecom duct operators: National Telecom Public Company Limited and licensed carriers',
        publisher: 'National Telecom Public Company Limited and licensed carriers',
      },
      {
        kind: 'enquiry',
        id: 'bma-unified-utility-enquiry',
        title: 'BMA unified utility enquiry (routes all utility requests)',
        url: 'https://bma-utility.bangkok.go.th/',
        publisher: 'Bangkok Metropolitan Administration (กรุงเทพมหานคร)',
        note: 'The single entry point a developer uses to lodge the utility checks at once.',
      },
    ],
  };
}

function boreholesEntry(): PhysicalConstraint {
  return {
    id: 'geotechnical-boreholes',
    name: 'Ground readings for this plot',
    status: 'unknown',
    statement:
      'No public borehole log with readings was found for an individual Bangkok plot. The subsoil entry above is therefore cited city-wide literature, and the foundation note below inherits the same limit.',
    consequence:
      'Commission boreholes to the design depth by a licensed geotechnical engineer before foundation design. Nothing in this panel replaces that work, and nothing here reads as a geotechnical clearance.',
    support: [enquiryBoreholes()],
  };
}

export interface ConstraintInput {
  plot: LonLat[];
  origin: LonLat;
  /** Projects EPSG:4326 to origin-relative EPSG:32647 local metres. */
  toLocal: (lonLat: LonLat, origin: LonLat) => { x: number; y: number };
  fixture?: RailFixture;
}

/**
 * The panel's constraint list, in reading order: the legal zone first (it is
 * the fact a developer needs earliest), then what the snapshot measures, then
 * the literature assumptions, then the open enquiries.
 */
export function physicalConstraints(input: ConstraintInput): PhysicalConstraint[] {
  const fixture = input.fixture ?? railFixture;
  const { plot, origin, toLocal } = input;
  const alignments = groupAlignments(fixture);
  const alignmentEntries: PhysicalConstraint[] = [];
  const mrt = alignments.find((group) => group.kind === 'tunnel');
  const bts = alignments.find((group) => group.kind !== 'tunnel');
  if (alignments.length) {
    if (mrt) alignmentEntries.push(railAlignmentEntry(fixture, mrt));
    if (bts) alignmentEntries.push(railAlignmentEntry(fixture, bts));
  } else {
    alignmentEntries.push({
      id: 'rail-alignments',
      name: 'Rail alignments through the study area',
      status: 'unknown',
      statement: 'No rail alignment is recorded in the rail fixture for this site snapshot.',
      consequence:
        'The open-data rail layer could not be read when the fixture was built; ask MRTA (underground) and BTSC (elevated) for infrastructure plans before building near Silom Road.',
      support: [enquiryMrtaPlans(), enquiryBtcs()],
    });
  }
  return [
    mrtZoneEntry(),
    distanceEntry(fixture, plot, origin, toLocal),
    ...alignmentEntries,
    stationsEntry(fixture),
    subsoilProfileEntry(),
    landSubsidenceEntry(),
    floodExposureEntry(),
    groundElevationEntry(),
    buriedUtilitiesEntry(),
    boreholesEntry(),
  ];
}

/**
 * Storeys at which the note moves to the deep-foundation reading. Eight
 * storeys spans 22-36 m at the product's floor heights, straddling the Thai
 * high-rise break of 23 m; the product default of seven storeys deliberately
 * stays below it, so the untouched example reads the cautious low note.
 */
export const DEEP_FOUNDATION_STOREYS = 8;

export function foundationPlausibilityNote(targetFloors: number, floorHeightM: number): FoundationNote {
  const floors = Math.max(1, Math.round(targetFloors));
  const heightM = Math.round(floors * floorHeightM);
  const deep = floors >= DEEP_FOUNDATION_STOREYS;
  const statement = deep
    ? `A ${floors}-storey request (about ${heightM} m) is a deep-foundation project on Bangkok ground. Published stratigraphy: soft marine clay about 14 m thick, stiffer clays below it, first dense sand at about 26-37 m. Piles must reach a dense sand stratum; published high-rise practice puts pile tips deeper, into the first or second dense sand.`
    : `A ${floors}-storey request (about ${heightM} m) is light enough that the published Bangkok profile does not force the deepest piling by itself: the soft marine clay still runs about 14 m thick, and published low-rise practice uses piles tipped in the first dense sand layer (about 23-28 m).`;
  return {
    name: `Foundation plausibility at ${floors} storeys`,
    status: 'assumed',
    statement,
    consequence:
      'This is an assumption about central Bangkok from cited literature, not a measurement of this plot. It is not a geotechnical clearance; boreholes on the plot decide the actual foundation.',
    support: [supportSubsoilLikitlersuang(), supportPilingTeparaksa(), enquiryBoreholes()],
    targetFloors: floors,
    approxHeightM: heightM,
  };
}
