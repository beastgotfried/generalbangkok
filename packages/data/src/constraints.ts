import type { Evidence, LonLat, Point2, SourceReference } from '@sitelens/domain';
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

/** Alias of canonical Point2 from @sitelens/domain to avoid schema duplication. */
export type LocalPoint = Point2;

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
  sources: SourceReference[];
  attribution: string;
  dataTimestamp: string;
}

const railFixture = railFixtureJson as unknown as RailFixture;

/* Literature and institutional records. Each entry below cites these by id;
   a constraint without one of them would be an undocumented claim. */

const supportGazette = (): ConstraintSupport => ({
  kind: 'source',
  id: 'mrt-zone-gazette-2565',
  title: 'MOT MRT building-restriction safety zone announcement (gazette volume/part UNVERIFIED)',
  publisher: 'Royal Thai Government Gazette',
});

const supportMrtaConditions = (): ConstraintSupport => ({
  kind: 'source',
  id: 'mrta-conditions-2568',
  title: 'MRTA safety-zone construction conditions (MRT Blue Line, B.E. 2568)',
  url: 'https://www.mrta.co.th/en/announce1/32255',
  publisher: 'MRTA',
});

const enquiryMrtaZone = (): ConstraintSupport => ({
  kind: 'enquiry',
  id: 'mrta-zone-confirmation',
  title: 'MRTA: written safety-zone boundary and consent conditions',
  publisher: 'MRTA',
});

const supportSubsoilLikitlersuang = (): ConstraintSupport => ({
  kind: 'source',
  id: 'subsoil-likitlersuang-2013',
  title: 'Small strain stiffness of Bangkok Clays (Soils & Foundations, 2013)',
  url: 'https://doi.org/10.1016/j.sandf.2013.06.003',
  publisher: 'Likitlersuang et al.',
});

const supportPilingTeparaksa = (): ConstraintSupport => ({
  kind: 'source',
  id: 'piling-teparaksa',
  title: 'Current practice of piling works in Bangkok subsoils',
  url:
    'https://www.press-in.org/_upload/files/Newsletter/topics/special%20contribution/Special%20Cotribution%20from%20Thailand.pdf',
  publisher: 'W. Teparaksa, Chulalongkorn Univ.',
});

const supportSubsidenceDgr = (): ConstraintSupport => ({
  kind: 'source',
  id: 'subsidence-dgr-chapter',
  title: 'Groundwater Environment in Bangkok (ch. 11, 2016)',
  url:
    'https://community.connective-cities.net/system/files/2022-05/Groundwater%20Environment%20in%20Bangkok%20and%20the%20Surrounding%20Vicinity%2C%20Thailand.pdf',
  publisher: 'Dept. of Groundwater Resources',
});

const supportSubsidencePhienwej = (): ConstraintSupport => ({
  kind: 'source',
  id: 'subsidence-phienwej-2006',
  title: 'Land subsidence in Bangkok, Thailand (Eng. Geology, 2006)',
  url: 'https://doi.org/10.1016/j.enggeo.2005.10.004',
  publisher: 'Phien-wej et al.',
});

const supportElevationPanya = (): ConstraintSupport => ({
  kind: 'source',
  id: 'flood-elevation-panya-2009',
  title: 'Bangkok Metropolitan Region Climate Adaptation Study (2009)',
  url:
    'https://documents1.worldbank.org/curated/en/834261468025503285/pdf/508980ESW0v10P1pt1bangkok1report111.pdf',
  publisher: 'Panya Consultants / World Bank',
});

const supportFlood2011 = (): ConstraintSupport => ({
  kind: 'source',
  id: 'flood-2011-rapid-assessment',
  title: 'Thai Flood 2011 Rapid Assessment (2012)',
  url:
    'https://documents1.worldbank.org/curated/en/262141468118140200/pdf/698220WP0v20P10se0Only060Box370022B.pdf',
  publisher: 'World Bank',
});

const enquiryBoreholes = (): ConstraintSupport => ({
  kind: 'enquiry',
  id: 'boreholes-on-plot',
  title: 'Plot boreholes to design depth',
  publisher: 'Licensed geotechnical engineer (Thailand)',
});

const enquiryBtcs = (): ConstraintSupport => ({
  kind: 'enquiry',
  id: 'btcs-clearing-conditions',
  title: 'BTSC: viaduct crane, hoarding, and oversail clearances',
  publisher: 'BTSC',
});

const enquiryMrtaPlans = (): ConstraintSupport => ({
  kind: 'enquiry',
  id: 'mrta-infrastructure-plans',
  title: 'MRTA: corridor infrastructure plans and wayleave',
  publisher: 'MRTA',
});

/** The fixture source record, built per snapshot so the date stays true. */
function supportFixture(fixture: RailFixture): ConstraintSupport {
  const source = fixture.sources.find((candidate) => candidate.id === 'osm-overpass-rail');
  return {
    kind: 'source',
    id: 'osm-rail-fixture',
    title: source?.title ?? 'OpenStreetMap rail extract fixture',
    url: 'https://www.openstreetmap.org/copyright',
    publisher: `OpenStreetMap contributors (${fixture.dataTimestamp.slice(0, 10)})`,
  };
}

function supportMrtaZoneEntitlement(): ConstraintSupport {
  return {
    kind: 'source',
    id: 'mrta-act-2543',
    title: 'MRTA Act B.E. 2543 (2000), sections 37–38',
    publisher: 'Royal Thai Government Gazette',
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
  const layers = group.layers.length ? ` (layer${group.layers.length > 1 ? 's' : ''} ${group.layers.join('/')})` : '';
  const approximate = group.approximateNote ? ' Partly tagged approximate in OSM.' : '';
  if (isMrt) {
    const shafts = fixture.shafts.length;
    return {
      id: 'rail-alignment-mrt-blue-line',
      name: 'MRT tunnel under the study area',
      status: 'verified',
      statement:
        `~${metresText(group.lengthM)} m of ${group.name} tunnel${layers}, ${group.tracks} track way${group.tracks === 1 ? '' : 's'}` +
        `${shafts > 0 ? `, ${shafts} ventilation shaft${shafts === 1 ? '' : 's'}` : ''}.${approximate}`,
      consequence:
        'Volunteer OSM alignment, not a legal survey or gazetted corridor; confirm exact tunnel clearance with MRTA.',
      support: [supportFixture(fixture), supportGazette(), supportMrtaConditions()],
    };
  }
  return {
    id: 'rail-alignment-bts-silom-line',
    name: 'BTS viaduct over the study area',
    status: 'verified',
    statement: `~${metresText(group.lengthM)} m of ${group.name} elevated viaduct${layers}, ${group.tracks} track way${group.tracks === 1 ? '' : 's'}.`,
    consequence:
      'Constrains cranes, hoardings, and oversail. No gazetted BTS zone found; this entry makes no zone claim — confirm clearances with BTSC.',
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
    name: 'Distance to mapped MRT alignment',
    status: 'verified',
    statement: `Plot stands about ${metresText(distance)} m from the mapped MRT Blue Line centreline (straight line, EPSG:32647 local metres).`,
    consequence:
      'Measured proximity only, not compliance. Confirm safety-zone coverage directly with MRTA.',
    support: [supportFixture(fixture), supportGazette(), enquiryMrtaZone()],
  };
}

function stationsEntry(fixture: RailFixture): PhysicalConstraint {
  if (!fixture.stations.length) {
    return {
      id: 'rail-stations',
      name: 'Rail stations serving the study area',
      status: 'unknown',
      statement: 'No rail stations recorded in this snapshot.',
      consequence: 'Ask MRTA (MRT) and BTSC (BTS) for station clearance rules.',
      support: [enquiryMrtaPlans(), enquiryBtcs()],
    };
  }
  return {
    id: 'rail-stations',
    name: 'Rail stations serving the study area',
    status: 'verified',
    statement: `${fixture.stations.length} mapped stations: ${fixture.stations
      .map(stationLabel)
      .join('; ')}.`,
    consequence:
      'Confirm structural clearances for station boxes, vents, and entrances.',
    support: [supportFixture(fixture), ...stationOperatorEnquiries(fixture)],
  };
}

function mrtZoneEntry(): PhysicalConstraint {
  return {
    id: 'mrt-building-restriction-zone',
    name: 'MRT building-restriction safety zone',
    status: 'assumed',
    statement:
      'MRTA Act B.E. 2543 (ss. 37-38): building inside the zone needs MRTA consent plus an impact check (not a ban). Gazette citation not confirmed.',
    consequence:
      'Kept as assumption — gazetted plan is a 1:50,000 schematic and no corridor width is published at usable resolution. Confirm coverage in person at MRTA HQ.',
    support: [supportGazette(), supportMrtaZoneEntitlement(), supportMrtaConditions(), enquiryMrtaZone()],
  };
}

function subsoilProfileEntry(): PhysicalConstraint {
  return {
    id: 'subsoil-profile',
    name: 'Subsoil under central Bangkok',
    status: 'assumed',
    statement:
      'Published layers: fill 0-1 m; soft to medium-stiff clays to about 14 m; stiff clays to 26 m; first dense sand at about 26-37 m; second dense sand 45-52 m. Piles must reach a dense sand stratum.',
    consequence:
      'City-wide literature assumption, not a reading of this plot or a borehole log.',
    support: [supportSubsoilLikitlersuang(), supportPilingTeparaksa(), enquiryBoreholes()],
  };
}

function landSubsidenceEntry(): PhysicalConstraint {
  return {
    id: 'land-subsidence',
    name: 'City-wide land subsidence',
    status: 'assumed',
    statement:
      'Regional average ~1 cm/yr (up to 2 cm/yr in surrounding provinces; 1980s peak 5-10 cm/yr).',
    consequence:
      'City-wide baseline only; set ground, road, and drain levels from a site survey.',
    support: [supportSubsidenceDgr(), supportSubsidencePhienwej()],
  };
}

function floodExposureEntry(): PhysicalConstraint {
  return {
    id: 'flood-exposure',
    name: 'Flood exposure and site level',
    status: 'assumed',
    statement:
      'Flat delta ~1-2 m above mean sea level (2011 floods affected 66 of 77 provinces).',
    consequence:
      'Set finished floor levels from a site survey and BMA street drainage rules.',
    support: [
      supportElevationPanya(),
      supportFlood2011(),
      {
        kind: 'enquiry',
        id: 'bma-drainage-requirements',
        title: 'BMA Drainage: finished floor level and street drain connection',
        publisher: 'Bangkok Metropolitan Administration',
      },
    ],
  };
}

/*
 * The ground in the 3D and plan views is one flat plane at a single level.
 * Stating it explicitly keeps the assumption visible to every reader.
 */
function groundElevationEntry(): PhysicalConstraint {
  return {
    id: 'ground-elevation',
    name: 'Ground surface and site levels',
    status: 'assumed',
    statement:
      'Model draws one flat plane (~1-2 m MSL city average). No terrain model, contours, or slope carried.',
    consequence:
      'Storey heights are relative to zero, not from a datum. Run a topographic survey for real levels and street falls.',
    support: [
      supportElevationPanya(),
      {
        kind: 'enquiry',
        id: 'topographic-survey',
        title: 'Topographic survey of the plot, levelled to a national datum',
        publisher: 'Licensed surveyor (Thailand)',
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
      'Power (MEA), water (MWA), drains (BMA), and telecom ducts are not open data; model refuses to guess routes.',
    consequence:
      'Treat underground services as unexamined; lodge checks via the BMA unified utility portal.',
    support: [
      {
        kind: 'enquiry',
        id: 'utility-enquiry-electricity',
        title: 'Metropolitan Electricity Authority (MEA): underground lines and wayleaves',
        publisher: 'MEA',
      },
      {
        kind: 'enquiry',
        id: 'utility-enquiry-water',
        title: 'Metropolitan Waterworks Authority (MWA): water mains and connections',
        publisher: 'MWA',
      },
      {
        kind: 'enquiry',
        id: 'utility-enquiry-drainage',
        title: 'BMA Drainage: drains and flood assets',
        publisher: 'BMA',
      },
      {
        kind: 'enquiry',
        id: 'utility-enquiry-telecom',
        title: 'Telecom ducts: National Telecom and licensed carriers',
        publisher: 'NT / licensed carriers',
      },
      {
        kind: 'enquiry',
        id: 'bma-unified-utility-enquiry',
        title: 'BMA unified utility enquiry portal',
        url: 'https://bma-utility.bangkok.go.th/',
        publisher: 'BMA',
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
      'No public borehole log exists for an individual Bangkok plot.',
    consequence:
      'Commission licensed boreholes to design depth before foundation design.',
    support: [enquiryBoreholes()],
  };
}

export interface ConstraintInput {
  plot: LonLat[];
  origin: LonLat;
  /** Projects EPSG:4326 to origin-relative EPSG:32647 local metres. */
  toLocal: (lonLat: LonLat, origin: LonLat) => Point2;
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
    ? `${floors}-storey request (~${heightM} m): deep-foundation project through soft marine clay about 14 m thick. Piles must reach a dense sand stratum (first 26-37 m or second 45-52 m).`
    : `${floors}-storey request (~${heightM} m): soft marine clay still runs about 14 m thick; low-rise piles typically tip in first dense sand (23-28 m).`;
  return {
    name: `Foundation plausibility at ${floors} storeys`,
    status: 'assumed',
    statement,
    consequence:
      'Literature assumption, not a measurement of this plot and not a geotechnical clearance. Plot boreholes decide the foundation.',
    support: [supportSubsoilLikitlersuang(), supportPilingTeparaksa(), enquiryBoreholes()],
    targetFloors: floors,
    approxHeightM: heightM,
  };
}
