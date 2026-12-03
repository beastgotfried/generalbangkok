import type {
  Assessment,
  BuildingUse,
  Finding,
  FindingStatus,
  FloorPlate,
  Polygon2,
  Scenario,
  Scheme,
  SchemeMetrics,
} from '@sitelens/domain';
import { fingerprintInput } from './fingerprint';
import {
  COORD_EPS_M,
  MIN_AREA_M2,
  clipPolygonsByHalfPlane,
  offsetPolygonInward,
  polygonArea,
  polygonBounds,
  polygonSetKey,
  polygonsArea,
  normalizePolygon,
  validatePolygon,
} from './geometry';
import { isValidLonLat, project } from './projection';
import {
  distanceToRoadSegmentM,
  makeRoadFrame,
  type RoadFrame,
} from './road';
import {
  effectiveZoneNumbers,
  frameCheck,
  resolvePlotZone,
  type ZoneResolution,
} from './zone-lookup';

export const ENGINE_VERSION = '0.1.0';
export const ASSESSMENT_SCHEMA_VERSION = 1;
const MAX_SAFETY_FLOORS = 200;

/**
 * The smallest plate that is booked as a storey. Below this a plate is the
 * spike the 2:1 height plane leaves at the top of a tall massing, not a floor
 * anyone can let or occupy: the Silom study counted a 13 m² scrap as
 * storey 29, padding both the delivered floor count and the GFA. 25 m² is
 * the smallest plate one usable unit with its circulation can stand on.
 */
export const MIN_USABLE_PLATE_AREA_M2 = 25;

const SOURCE_GEOMETRY = 'engine:geometry';
const SOURCE_PROJECTION = 'engine:epsg-32647';
const SOURCE_ROAD = 'engine:road-frontage';
const SOURCE_BUDGET = 'engine:far-osr-budget';
const SOURCE_PROFILE_FALLBACK = 'engine:rule-profile';
const SOURCE_PLOT = 'scenario:plot';
const SOURCE_ZONE = 'scenario:zone';
const SOURCE_ROAD_INPUT = 'scenario:road';
const SOURCE_PROGRAM = 'scenario:program';

const RULE_SOURCE_PLAN = 'bkk-plan-2013';
const RULE_SOURCE_ZONE_SERVICE = 'bma-plan-2556-zone-service';
const RULE_SOURCE_MR33 = 'mr33';
const RULE_SOURCE_MR55 = 'mr55';
const RULE_SOURCE_BMA = 'bma-building-2544';

/**
 * Checks that test whether the requested program was delivered, rather than
 * whether the delivered design is lawful. A site that allows 7 floors when 30
 * were asked for is not breaking a regulation, so a failure here must never
 * read as noncompliance. It is reported on its own terms by the finding.
 */
export const PROGRAM_CHECK_IDS: ReadonlySet<string> = new Set(['floor-count']);

interface ScreeningConfig {
  plotAreaM2: number;
  floorHeightM: number;
  targetFloors: number;
  coverageRatio: number;
  requiredOsrPercent: number;
  minimumOpenSpaceRatio: number;
  farMax: number;
  absoluteHeightM: number | null;
  highRiseThresholdM: number;
  highRiseMinimumRoadWidthM: number;
  highRiseSetbackM: number;
  sideSetbackM: number;
  roadWidthM: number;
  roadSetbackFromCentrelineM: number;
  roadHeightSlope: number;
  /** Effective zone the figures came from, for findings that must name it. */
  zoneLabel: string;
  zoneApplied: 'none' | 'resolved' | 'strictest' | 'fallback';
  /**
   * Which rule stopped the program short of its target floor count, in plain
   * words, or null when the target was met. A screening tool that quietly
   * returns 7 floors for a 30-floor request and calls it a pass is reporting
   * the opposite of what happened.
   */
  floorLimitReason: string | null;
}

function cite(scenario: Scenario, ...preferredIds: string[]): string[] {
  const available = new Map(scenario.rules.sources.map((source) => [source.id, source.id]));
  const matched = preferredIds.filter((id) => available.has(id));
  if (matched.length > 0) return matched;
  const all = scenario.rules.sources.map((source) => source.id).filter((id) => id.length > 0);
  return all.length > 0 ? all : [SOURCE_PROFILE_FALLBACK];
}

function allRuleSourceIds(scenario: Scenario): string[] {
  if (!Array.isArray(scenario.rules?.sources)) return [];
  return scenario.rules.sources
    .map((source) => source?.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
}

function oppositeRoadBoundaryPoint(road: RoadFrame): { x: number; y: number } {
  return {
    x: road.a.x - road.interiorNormal.x * (road.widthM / 2),
    y: road.a.y - road.interiorNormal.y * (road.widthM / 2),
  };
}

type PlateDraft = FloorPlate;

interface CandidateDraft {
  plates: FloorPlate[];
  metrics: SchemeMetrics;
  insetM: number;
  highRiseBase: boolean;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** "1 storey" / "7 storeys". Findings are read by people, not parsers. */
function countOf(value: number, one: string, many = `${one}s`): string {
  return `${value} ${value === 1 ? one : many}`;
}

function format(value: number, decimals = 2): string {
  return value.toFixed(decimals);
}

function numericTolerance(limit: number): number {
  return Math.max(1e-7, Math.abs(limit) * 1e-9);
}

function atMost(value: number, limit: number): boolean {
  return value <= limit + numericTolerance(limit);
}

function atLeast(value: number, limit: number): boolean {
  return value + numericTolerance(limit) >= limit;
}

function makeFinding(
  id: string,
  label: string,
  status: FindingStatus,
  measured: number | null,
  limit: number | null,
  unit: Finding['unit'],
  relation: Finding['relation'],
  explanation: string,
  sourceIds: readonly string[],
): Finding {
  const unique = [...new Set(sourceIds.filter((sourceId) => sourceId.length > 0))];
  return {
    id,
    label,
    status,
    measured,
    limit,
    unit,
    relation,
    explanation,
    sourceIds: unique.length > 0 ? unique : [SOURCE_GEOMETRY],
  };
}

function evidenceStatus(evidence: 'verified' | 'assumed' | 'unknown'): FindingStatus {
  return evidence === 'verified' ? 'pass' : 'unknown';
}

function evidenceFindings(
  scenario: Scenario,
  ruleSourceIds: readonly string[],
  zoneNarration: { status: FindingStatus; explanation: string } | null = null,
): Finding[] {
  const ruleSources = ruleSourceIds.length > 0 ? ruleSourceIds : [SOURCE_PROFILE_FALLBACK];
  return [
    makeFinding(
      'plot-evidence',
      'Plot boundary evidence',
      evidenceStatus(scenario.plotEvidence),
      null,
      null,
      'none',
      'informational',
      `Plot geometry evidence is "${scenario.plotEvidence}". A study boundary is not a verified cadastral parcel.`,
      [SOURCE_PLOT],
    ),
    makeFinding(
      'zone-evidence',
      'Zoning evidence',
      zoneNarration?.status ?? evidenceStatus(scenario.zoneEvidence),
      null,
      null,
      'none',
      'informational',
      zoneNarration?.explanation
      ?? `Zone evidence is "${scenario.zoneEvidence}". The selected rule profile is a modeled screening input, not an automatic zoning determination.`,
      [SOURCE_ZONE],
    ),
    makeFinding(
      'road-width-evidence',
      'Road width evidence',
      evidenceStatus(scenario.road.evidence),
      null,
      null,
      'none',
      'informational',
      `Road width evidence is "${scenario.road.evidence}". The frontage reserve is an input, not a surveyed road record.`,
      [SOURCE_ROAD_INPUT],
    ),
    makeFinding(
      'rule-status',
      'Rule profile status',
      scenario.rules.status === 'verified' ? 'pass' : 'unknown',
      null,
      null,
      'none',
      'informational',
      `Rule profile "${scenario.rules.id}" version "${scenario.rules.version}" has status "${scenario.rules.status}". Draft or reference rules are screening inputs only.`,
      ruleSources,
    ),
    makeFinding(
      'rule-source-coverage',
      'Rule source coverage',
      ruleSourceIds.length > 0 ? 'pass' : 'unknown',
      ruleSourceIds.length,
      1,
      'count',
      'at-least',
      ruleSourceIds.length > 0
        ? `The rule profile declares ${ruleSourceIds.length} source reference(s).`
        : 'The rule profile declares no source references; legal coverage is not verified.',
      ruleSources,
    ),
  ];
}

interface ZoneNarration {
  evidence: { status: FindingStatus; explanation: string };
  resolution: Finding | null;
  warnings: string[];
}

function zoneFigureText(zone: NonNullable<ReturnType<typeof effectiveZoneNumbers>['zone']>): string {
  const height = zone.maxHeightM === null ? 'no absolute height cap' : `a ${format(zone.maxHeightM, 1)} m absolute height cap`;
  const minLot = zone.minLotSqW === null ? 'no minimum lot size' : `a minimum lot size of ${zone.minLotSqW} sq wah`;
  const coverage =
    zone.impliedMaxCoveragePct === null
      ? 'coverage is not derivable because the zone sets FAR 0'
      : `building coverage cannot exceed ${format(zone.impliedMaxCoveragePct, 1)}% under the OSR floor (derived from OSR x FAR, not a plan row)`;
  const setbackRows = [zone.frontSetbackM, zone.sideSetbackM, zone.backSetbackM];
  const setbacks = setbackRows.some((value) => value !== null)
    ? `The plan row setbacks are front ${zone.frontSetbackM ?? 'unset'}, side ${zone.sideSetbackM ?? 'unset'}, back ${zone.backSetbackM ?? 'unset'} m; the engine keeps modeling setbacks from MR33/MR55/BMA bands and does not substitute this row.`
    : 'The plan row sets no setback figures for this zone.';
  return `FAR not more than ${zone.farMax}:1; OSR not less than ${zone.osrMinPercent}% of GFA; ${height}; ${minLot}; ${coverage}. ${setbacks}`;
}

function zoneNarration(input: {
  scenario: Scenario;
  resolution: ZoneResolution;
}): ZoneNarration {
  const { scenario, resolution } = input;
  const sourceIds = cite(scenario, RULE_SOURCE_ZONE_SERVICE, RULE_SOURCE_PLAN);
  if (resolution.kind === 'not-applicable') {
    return {
      evidence: {
        status: evidenceStatus(scenario.zoneEvidence),
        explanation: `Zone evidence is "${scenario.zoneEvidence}". The selected rule profile is a modeled screening input, not an automatic zoning determination.`,
      },
      resolution: null,
      warnings: [],
    };
  }
  if (resolution.kind === 'unknown') {
    const fallbackLabel = scenario.rules.zoneDetermination?.fallback;
    const fallbackSentence = fallbackLabel
      ? ` The assessment continues with the ${fallbackLabel.zoneCode} reference numbers (FAR ${fallbackLabel.farMax}:1, OSR ${fallbackLabel.osrMinPercent}%), applied only as a labelled fallback profile, not as a zoning determination.`
      : '';
    return {
      evidence: {
        status: 'unknown',
        explanation: `The plot falls outside every cached published plan polygon, so the zone is unknown, not guessed.${fallbackSentence} The scenario zone flag remains "${scenario.zoneEvidence}".`,
      },
      resolution: makeFinding(
        'zone-plan-resolution',
        'Published plan zone resolution',
        'unknown',
        null,
        null,
        'none',
        'informational',
        `Zone unknown: no cached plan polygon covers any part of the plot. The zone is not guessed.${fallbackSentence}`,
        sourceIds,
      ),
      warnings: fallbackLabel
        ? [`The plot is outside every cached plan zone; the result is zone unknown. The ${fallbackLabel.zoneCode} reference profile numbers are applied as a labelled fallback only.`]
        : [],
    };
  }
  const caution = resolution.nearBoundary ? ` Caution: ${resolution.nearBoundary.note}.` : '';
  if (resolution.kind === 'single') {
    const zone = resolution.zone;
    return {
      evidence: {
        status: 'pass',
        explanation: `The zone is read from the published plan layer: the plot polygon lies inside cached zone ${zone.zoneCode} (${format(100 * resolution.fraction, 1)}% of the plot area). A zone read from the official plan data is stronger evidence than an assumed reference profile. The scenario zone flag remains "${scenario.zoneEvidence}".${caution}`,
      },
      resolution: makeFinding(
        'zone-plan-resolution',
        'Published plan zone resolution',
        'pass',
        resolution.fraction,
        null,
        'ratio',
        'informational',
        `Every part of the plot is inside the published plan polygon for zone ${zone.zoneCode} (${zone.familyCode} family): ${zoneFigureText(zone)} The zone is read from the cached published plan polygons, not assumed.${caution}`,
        sourceIds,
      ),
      warnings: resolution.nearBoundary ? [resolution.nearBoundary.note] : [],
    };
  }
  const overlaps = resolution.overlaps;
  const parts = overlaps
    .map((overlap) => `zone ${overlap.zone.zoneCode} (${overlap.zone.familyCode} family) covers ${format(overlap.areaM2, 1)} m², ${format(100 * overlap.fraction, 1)}% of the plot`)
    .join('; ');
  const uncovered =
    resolution.uncoveredFraction > 1e-9
      ? ` A further ${format(100 * resolution.uncoveredFraction, 1)}% of the plot lies outside every cached plan polygon.`
      : '';
  const strictest = resolution.strictest;
  const strictSentence =
    `One zone must govern the whole plot, so the strictest of the touched zones is applied: ${zoneFigureText(strictest)}`;
  return {
    evidence: {
      status: 'unknown',
      explanation: `The plot straddles published plan zones, so no single zone is silently picked: ${parts}.${uncovered} ${strictSentence} The scenario zone flag remains "${scenario.zoneEvidence}".${caution}`,
    },
    resolution: makeFinding(
      'zone-plan-resolution',
      'Published plan zone resolution',
      'unknown',
      null,
      null,
      'none',
      'informational',
      `The plot straddles ${overlaps.length} published plan zone(s): ${parts}.${uncovered} ${strictSentence}`,
      sourceIds,
    ),
    warnings: [
      `The plot straddles published plan zones: ${overlaps.map((overlap) => overlap.zone.zoneCode).join(' and ')}. The strictest zone (${strictest.zoneCode}) is applied to the whole plot rather than one zone silently.`,
      ...(resolution.nearBoundary ? [resolution.nearBoundary.note] : []),
    ],
  };
}

function baseWarnings(scenario: Scenario, zoneLabel = scenario.rules.zoneCode): string[] {
  return [
    'Screening result only. It is not a planning approval, permit, or legal opinion.',
    `Rule profile "${scenario.rules.title}" (${scenario.rules.zoneCode}) status is "${scenario.rules.status}"; passing numeric checks does not establish legal compliance.`,
    `Plot evidence is "${scenario.plotEvidence}" and zone evidence is "${scenario.zoneEvidence}".`,
    `Road width evidence is "${scenario.road.evidence}".`,
    'The road is modeled as one explicit straight facing frontage. Corner plots, multiple roads, curved roads, and service roads are out of scope.',
    'The road-width front rule is a reference screening assumption: width < 10 m uses 6 m from the centreline; 10 m to 20 m uses 0.6 x width; width > 20 m uses width / 2 + 2 m.',
    'Road-height slope cuts each floor plate with a half-plane at the floor TOP elevation, oriented toward the plot interior. Height must not exceed roadHeightSlope x the perpendicular distance to the opposite road-reserve boundary. The centreline is not the plane origin.',
    `The ${zoneLabel} OSR (open space / GFA) and the BMA land-area open-space ratio (open space / plot area) are separate tests. Both are checked and reported.`,
    'Bounding boxes, centroid scaling, and degree-based areas are never used for candidates or area results.',
  ];
}

function configReasons(scenario: Scenario): string[] {
  const reasons: string[] = [];
  if (scenario.schemaVersion !== 1) reasons.push('Scenario schemaVersion must be 1.');
  if (!Array.isArray(scenario.plot) || scenario.plot.length < 3) {
    reasons.push('Plot must contain at least 3 longitude/latitude vertices.');
  }
  if (!isValidLonLat(scenario.origin)) reasons.push('Scenario origin must be a finite EPSG:4326 longitude/latitude pair.');
  if (!['condominium', 'office'].includes(scenario.program.use)) {
    reasons.push('Program use must be "condominium" or "office".');
  }
  if (!finite(scenario.program.floorHeightM) || scenario.program.floorHeightM <= 0) {
    reasons.push('Program floorHeightM must be a finite positive number.');
  }
  if (!Number.isInteger(scenario.program.targetFloors) || scenario.program.targetFloors < 1) {
    reasons.push('Program targetFloors must be a positive integer.');
  }
  if (
    !finite(scenario.program.coverageRatio) ||
    scenario.program.coverageRatio <= 0 ||
    scenario.program.coverageRatio > 1
  ) {
    reasons.push('Program coverageRatio must be greater than 0 and at most 1.');
  }
  if (!finite(scenario.road.widthM) || scenario.road.widthM <= 0) {
    reasons.push('Road widthM must be a finite positive number.');
  }
  if (!isValidLonLat(scenario.road.a) || !isValidLonLat(scenario.road.b)) {
    reasons.push('Road endpoints must be finite EPSG:4326 longitude/latitude pairs.');
  }
  if (!['verified', 'assumed', 'unknown'].includes(scenario.plotEvidence)) {
    reasons.push('plotEvidence is not a supported evidence value.');
  }
  if (!['verified', 'assumed', 'unknown'].includes(scenario.zoneEvidence)) {
    reasons.push('zoneEvidence is not a supported evidence value.');
  }
  if (!['verified', 'assumed', 'unknown'].includes(scenario.road.evidence)) {
    reasons.push('Road evidence is not a supported evidence value.');
  }
  const rules = scenario.rules;
  if (!['reference', 'verified', 'draft'].includes(rules.status)) {
    reasons.push('Rule profile status is not supported.');
  }
  if (!finite(rules.farMax) || rules.farMax <= 0) reasons.push('Rule farMax must be a finite positive number.');
  if (!finite(rules.osrMinPercent) || rules.osrMinPercent < 0) {
    reasons.push('Rule osrMinPercent must be a finite non-negative number.');
  }
  if (!finite(rules.sideSetbackM) || rules.sideSetbackM < 0) {
    reasons.push('Rule sideSetbackM must be a finite non-negative number.');
  }
  if (rules.absoluteHeightM !== null && (!finite(rules.absoluteHeightM) || rules.absoluteHeightM <= 0)) {
    reasons.push('Rule absoluteHeightM must be null or a finite positive number.');
  }
  if (!finite(rules.roadHeightSlope) || rules.roadHeightSlope <= 0) {
    reasons.push('Rule roadHeightSlope must be a finite positive number: height divided by perpendicular distance to the opposite road-reserve boundary.');
  }
  if (!rules.minimumOpenSpaceRatio || typeof rules.minimumOpenSpaceRatio !== 'object') {
    reasons.push('Rule minimumOpenSpaceRatio must contain a value for each supported use.');
  } else {
    for (const use of ['condominium', 'office'] as const) {
      const ratio = rules.minimumOpenSpaceRatio[use];
      if (!finite(ratio) || ratio < 0 || ratio > 1) {
        reasons.push(`Rule minimumOpenSpaceRatio.${use} must be a land-area open-space ratio from 0 to 1.`);
      }
    }
  }
  if (!rules.highRise || typeof rules.highRise !== 'object') {
    reasons.push('Rule highRise configuration is missing.');
  } else {
    if (!finite(rules.highRise.thresholdM) || rules.highRise.thresholdM <= 0) {
      reasons.push('Rule highRise.thresholdM must be a finite positive number.');
    }
    if (!finite(rules.highRise.minimumRoadWidthM) || rules.highRise.minimumRoadWidthM <= 0) {
      reasons.push('Rule highRise.minimumRoadWidthM must be a finite positive number.');
    }
    if (!finite(rules.highRise.setbackM) || rules.highRise.setbackM < 0) {
      reasons.push('Rule highRise.setbackM must be a finite non-negative number.');
    }
  }
  if (!Array.isArray(rules.sources)) reasons.push('Rule sources must be an array.');
  if (!Array.isArray(rules.scopeNotes)) reasons.push('Rule scopeNotes must be an array.');
  return reasons;
}

function projectPlot(scenario: Scenario): { polygon: Polygon2 | null; error: string | null } {
  if (!Array.isArray(scenario.plot) || scenario.plot.length < 3) {
    return { polygon: null, error: 'Plot must contain at least 3 longitude/latitude vertices.' };
  }
  const outer: { x: number; y: number }[] = [];
  for (let index = 0; index < scenario.plot.length; index += 1) {
    const point = scenario.plot[index];
    if (!point || !isValidLonLat(point)) {
      return { polygon: null, error: `Plot vertex ${index} is not a finite EPSG:4326 longitude/latitude pair.` };
    }
    try {
      outer.push(project(point, scenario.origin));
    } catch (error) {
      return {
        polygon: null,
        error: error instanceof Error ? error.message : `Plot vertex ${index} could not be projected.`,
      };
    }
  }
  return { polygon: { outer, holes: [] }, error: null };
}

function infeasibleAssessment(
  scenario: Scenario,
  fingerprint: string,
  plot: Polygon2,
  plotAreaM2: number,
  reasons: readonly string[],
  failureFindings: readonly Finding[],
  extraWarnings: readonly string[] = [],
  /**
   * The buildable region, where one was established before the failure. An
   * empty region and a region the caller never computed are both [], so a
   * caller that has one must pass it; the plan view draws this array.
   */
  buildable: readonly Polygon2[] = [],
): Assessment {
  const ruleSourceIds = allRuleSourceIds(scenario);
  return {
    schemaVersion: ASSESSMENT_SCHEMA_VERSION,
    engineVersion: ENGINE_VERSION,
    inputFingerprint: fingerprint,
    plot,
    buildable: [...buildable],
    envelope: [],
    plotAreaM2,
    maxGfaM2: 0,
    schemes: [],
    findings: [...failureFindings, ...evidenceFindings(scenario, ruleSourceIds)],
    // Warnings are a set of distinct statements. A caller that already
    // accumulated the base warnings must not make them appear twice.
    warnings: [...new Set([...baseWarnings(scenario), ...reasons, ...extraWarnings])],
    verdict: 'infeasible',
  };
}

function floorsBelowHeight(thresholdM: number, floorHeightM: number): number {
  if (!(thresholdM > 0) || !(floorHeightM > 0)) return 0;
  return Math.max(0, Math.ceil(thresholdM / floorHeightM - 1e-9) - 1);
}

function buildBaseRegion(
  plot: Polygon2,
  sideSetbackM: number,
  road: RoadFrame,
  extraRoadMinDistanceM = 0,
): Polygon2[] {
  const offset = offsetPolygonInward([plot], sideSetbackM);
  if (offset.length === 0) return [];
  return clipPolygonsByHalfPlane(offset, {
    point: road.a,
    normal: road.interiorNormal,
    minDistanceM: Math.max(road.setbackFromCentrelineM, extraRoadMinDistanceM),
  });
}

interface FootprintDepthSpan {
  minDepth: number;
  maxDepth: number;
  areaM2: number;
}

function footprintDepthSpan(footprint: readonly Polygon2[], road: RoadFrame): FootprintDepthSpan {
  const origin = oppositeRoadBoundaryPoint(road);
  const nx = road.interiorNormal.x;
  const ny = road.interiorNormal.y;
  let minDepth = Number.POSITIVE_INFINITY;
  let maxDepth = Number.NEGATIVE_INFINITY;
  for (const polygon of footprint) {
    for (const ring of [polygon.outer, ...polygon.holes]) {
      for (const point of ring) {
        const depth = (point.x - origin.x) * nx + (point.y - origin.y) * ny;
        if (depth < minDepth) minDepth = depth;
        if (depth > maxDepth) maxDepth = depth;
      }
    }
  }
  return { minDepth, maxDepth, areaM2: polygonsArea(footprint) };
}

/**
 * The islands of a plate that may be booked as a storey.
 *
 * The 25 m² gate is per island, never on the sum of the islands. Summing let
 * a plate that the road-height plane had cut into slivers pass the gate as a
 * whole: three 9 m² scraps added up to 27 m² and were booked as one storey
 * that no one could let, occupy, or even reach. A counted storey is a set of
 * usable islands; each one has to be able to hold a unit and its circulation
 * on its own, because nothing connects them above the ground.
 */
function usablePlateIslands(polygons: readonly Polygon2[]): Polygon2[] {
  return polygons.filter(
    (polygon) => polygonArea(polygon) >= MIN_USABLE_PLATE_AREA_M2 - numericTolerance(MIN_USABLE_PLATE_AREA_M2),
  );
}

function buildPlate(
  footprint: readonly Polygon2[],
  level: number,
  config: ScreeningConfig,
  road: RoadFrame,
  span?: FootprintDepthSpan,
): PlateDraft | null {
  const topElevation = level * config.floorHeightM;
  // The legal 2:1 plane is measured from the opposite road-reserve boundary,
  // not from the centreline. height <= slope * distance to that boundary.
  const distanceFromOppositeBoundaryM = topElevation / config.roadHeightSlope;
  if (span) {
    if (span.maxDepth <= distanceFromOppositeBoundaryM - 1e-6) return null;
    if (span.minDepth >= distanceFromOppositeBoundaryM + 1e-3) {
      const islands = usablePlateIslands(footprint);
      const areaM2 = polygonsArea(islands);
      if (islands.length === 0 || areaM2 <= MIN_AREA_M2 || areaM2 < MIN_USABLE_PLATE_AREA_M2) return null;
      return {
        level,
        elevationM: (level - 1) * config.floorHeightM,
        heightM: config.floorHeightM,
        polygons: islands,
        areaM2,
      };
    }
  }
  const clipped = clipPolygonsByHalfPlane(footprint, {
    point: oppositeRoadBoundaryPoint(road),
    normal: road.interiorNormal,
    minDistanceM: distanceFromOppositeBoundaryM,
  });
  if (clipped.length === 0) return null;
  /*
   * Each island is gated on its own before the plate is summed. A plate too
   * small for one usable unit is not a storey, and neither is a plate made
   * only of such islands: booking the spike the height plane leaves near the
   * top would pad the floor count and the GFA with space no one can occupy.
   */
  const islands = usablePlateIslands(clipped);
  if (islands.length === 0) return null;
  const areaM2 = polygonsArea(islands);
  if (areaM2 <= MIN_AREA_M2) return null;
  return {
    level,
    elevationM: (level - 1) * config.floorHeightM,
    heightM: config.floorHeightM,
    polygons: islands,
    areaM2,
  };
}

function buildUniformPlates(
  footprint: readonly Polygon2[],
  maxFloors: number,
  config: ScreeningConfig,
  road: RoadFrame,
  span?: FootprintDepthSpan,
): PlateDraft[] {
  if (footprint.length === 0 || maxFloors < 1) return [];
  const depthSpan = span ?? footprintDepthSpan(footprint, road);
  const plates: PlateDraft[] = [];
  for (let level = 1; level <= maxFloors; level += 1) {
    const plate = buildPlate(footprint, level, config, road, depthSpan);
    if (!plate) break;
    plates.push(plate);
  }
  return plates;
}

function computeMetrics(plates: readonly PlateDraft[], plotAreaM2: number): SchemeMetrics | null {
  if (plates.length === 0) return null;
  /*
   * Every plate is the same base region cut by the road height plane at its own
   * level, and that plane only cuts more as the level rises, so the plates are
   * nested and the lowest one contains all the others. The ground footprint is
   * therefore the largest plate and needs no union.
   *
   * Unioning the nested, near-coincident plates was also a live crash:
   * polygon-clipping loses its sweep-line invariants on that input, which the
   * shipped Silom study reached at 18 storeys. `input-range.test.ts` holds both
   * the nesting property this identity rests on and the whole slider range.
   */
  const footprintAreaM2 = Math.max(...plates.map((plate) => plate.areaM2));
  if (footprintAreaM2 <= MIN_AREA_M2) return null;
  const grossFloorAreaM2 = plates.reduce((sum, plate) => sum + plate.areaM2, 0);
  if (grossFloorAreaM2 <= MIN_AREA_M2) return null;
  const openSpaceM2 = Math.max(0, plotAreaM2 - footprintAreaM2);
  const heightM = Math.max(...plates.map((plate) => plate.elevationM + plate.heightM));
  return {
    plotAreaM2,
    footprintAreaM2,
    grossFloorAreaM2,
    openSpaceM2,
    far: grossFloorAreaM2 / plotAreaM2,
    osrPercent: (100 * openSpaceM2) / grossFloorAreaM2,
    heightM,
    floors: plates.length,
  };
}

function metricsSatisfy(
  metrics: SchemeMetrics,
  config: ScreeningConfig,
  highRiseBase: boolean,
): boolean {
  if (metrics.grossFloorAreaM2 <= MIN_AREA_M2 || metrics.footprintAreaM2 <= MIN_AREA_M2) return false;
  if (!atMost(metrics.far, config.farMax)) return false;
  if (!atLeast(metrics.osrPercent, config.requiredOsrPercent)) return false;
  const landOpenSpaceRatio = metrics.openSpaceM2 / metrics.plotAreaM2;
  if (!atLeast(landOpenSpaceRatio, config.minimumOpenSpaceRatio)) return false;
  if (!atMost(metrics.footprintAreaM2 / metrics.plotAreaM2, config.coverageRatio)) return false;
  if (config.absoluteHeightM !== null && !atMost(metrics.heightM, config.absoluteHeightM)) return false;
  const highRiseTriggered =
    config.highRiseThresholdM > 0 && metrics.heightM + numericTolerance(config.highRiseThresholdM) >= config.highRiseThresholdM;
  if (highRiseTriggered) {
    if (!highRiseBase) return false;
    if (!atLeast(config.roadWidthM, config.highRiseMinimumRoadWidthM)) return false;
    // The all-round setback is applied as max(side, highRise), so testing it
    // against highRiseSetbackM can never fail.
  }
  return true;
}

function candidateFromPlates(
  plates: readonly PlateDraft[],
  plotAreaM2: number,
  insetM: number,
  highRiseBase: boolean,
  config: ScreeningConfig,
): CandidateDraft | null {
  const metrics = computeMetrics(plates, plotAreaM2);
  if (!metrics) return null;
  if (!metricsSatisfy(metrics, config, highRiseBase)) return null;
  return { plates: [...plates], metrics, insetM, highRiseBase };
}

function findUniformCandidate(
  footprint: readonly Polygon2[],
  maxFloors: number,
  config: ScreeningConfig,
  road: RoadFrame,
  insetM: number,
  highRiseBase: boolean,
  precomputedPlates?: readonly PlateDraft[],
): CandidateDraft | null {
  if (footprint.length === 0 || maxFloors < 1) return null;
  const plates = precomputedPlates ?? buildUniformPlates(footprint, maxFloors, config, road);
  for (let floors = plates.length; floors >= 1; floors -= 1) {
    const candidate = candidateFromPlates(
      plates.slice(0, floors),
      config.plotAreaM2,
      insetM,
      highRiseBase,
      config,
    );
    if (candidate) return candidate;
  }
  return null;
}

function offsetBase(base: readonly Polygon2[], insetM: number): Polygon2[] {
  if (insetM <= 0) return [...base];
  return offsetPolygonInward(base, insetM);
}

/** Find the smallest extra inset that lets one floor satisfy coverage, FAR, and OSR. */
function findMinimumInsetForOneFloor(
  base: readonly Polygon2[],
  config: ScreeningConfig,
  road: RoadFrame,
): number | null {
  const bounds = polygonBounds(base);
  if (!bounds) return null;
  const minDimension = Math.min(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  if (!(minDimension > 0)) return null;
  const test = (insetM: number): CandidateDraft | null => {
    const eroded = offsetBase(base, insetM);
    if (eroded.length === 0) return null;
    return findUniformCandidate(eroded, 1, config, road, insetM, false);
  };
  let upper: number | null = null;
  for (const fraction of [0.49, 0.35, 0.25, 0.18, 0.12, 0.08, 0.05, 0.03, 0.015]) {
    const insetM = minDimension * fraction;
    if (!(insetM > 0)) continue;
    if (test(insetM)) {
      upper = insetM;
      break;
    }
  }
  if (upper === null) return null;
  let lower = 0;
  let high = upper;
  for (let iteration = 0; iteration < 30; iteration += 1) {
    const middle = (lower + high) / 2;
    if (test(middle)) high = middle;
    else lower = middle;
  }
  let rounded = Math.ceil(high * 1000) / 1000;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (test(rounded)) return rounded;
    rounded += 0.001;
    if (rounded > upper + 0.05) break;
  }
  return null;
}

interface ErodedCacheEntry {
  polygons: Polygon2[];
  span: FootprintDepthSpan | null;
  platesByLevel: Map<number, PlateDraft | null>;
}

function findFootprintFirstCandidate(
  base: readonly Polygon2[],
  maxFloors: number,
  config: ScreeningConfig,
  road: RoadFrame,
  precomputedPlates?: readonly PlateDraft[],
): CandidateDraft | null {
  if (base.length === 0 || maxFloors < 1) return null;
  const direct = findUniformCandidate(base, maxFloors, config, road, 0, false, precomputedPlates);
  if (direct) return direct;
  const insetM = findMinimumInsetForOneFloor(base, config, road);
  if (insetM === null) return null;
  const eroded = offsetBase(base, insetM);
  return findUniformCandidate(eroded, maxFloors, config, road, insetM, false);
}

function getCachedPlate(
  entry: ErodedCacheEntry,
  level: number,
  config: ScreeningConfig,
  road: RoadFrame,
): PlateDraft | null {
  if (entry.platesByLevel.has(level)) return entry.platesByLevel.get(level) ?? null;
  const plate = entry.span ? buildPlate(entry.polygons, level, config, road, entry.span) : null;
  entry.platesByLevel.set(level, plate);
  return plate;
}

function trySlenderAtInset(
  base: readonly Polygon2[],
  insetM: number,
  floors: number,
  config: ScreeningConfig,
  road: RoadFrame,
  highRiseBase: boolean,
  erodedCache?: Map<number, ErodedCacheEntry>,
): CandidateDraft | null {
  if (insetM <= 0) return null;
  let entry = erodedCache?.get(insetM);
  if (!entry) {
    const polygons = offsetBase(base, insetM);
    entry = {
      polygons,
      span: polygons.length > 0 ? footprintDepthSpan(polygons, road) : null,
      platesByLevel: new Map(),
    };
    erodedCache?.set(insetM, entry);
  }
  if (entry.polygons.length === 0 || !entry.span) return null;
  // Height-plane clipping is monotonic in level: if the top floor fails, no
  // full `floors`-storey stack can exist at this inset, avoiding lower clips.
  const topPlate = getCachedPlate(entry, floors, config, road);
  if (!topPlate) return null;
  if (floors === 1) {
    return candidateFromPlates([topPlate], config.plotAreaM2, insetM, highRiseBase, config);
  }
  const plates: PlateDraft[] = [];
  for (let level = 1; level < floors; level += 1) {
    const plate = getCachedPlate(entry, level, config, road);
    if (!plate) return null;
    plates.push(plate);
  }
  plates.push(topPlate);
  return candidateFromPlates(plates, config.plotAreaM2, insetM, highRiseBase, config);
}

/** Find a smaller-footprint, generally taller alternative by a deterministic inset search. */
function findSlenderCandidate(
  base: readonly Polygon2[],
  maxFloors: number,
  config: ScreeningConfig,
  road: RoadFrame,
  highRiseBase: boolean,
  precomputedBaseFloorCount?: number,
): CandidateDraft | null {
  if (base.length === 0 || maxFloors < 1) return null;
  const bounds = polygonBounds(base);
  if (!bounds) return null;
  const minDimension = Math.min(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  if (!(minDimension > 0)) return null;
  const minimumInset = Math.min(3, Math.max(0.5, minDimension * 0.03));
  const maximumInset = minDimension * 0.49;
  if (minimumInset >= maximumInset) return null;
  // An inward inset can only shrink the buildable base, so no slender inset can
  // reach higher than the un-eroded base under the same road height plane.
  const reachableFloors =
    precomputedBaseFloorCount ?? buildUniformPlates(base, maxFloors, config, road).length;
  if (reachableFloors < 1) return null;
  const erodedCache = new Map<number, ErodedCacheEntry>();
  for (let floors = reachableFloors; floors >= 1; floors -= 1) {
    const direct = trySlenderAtInset(base, minimumInset, floors, config, road, highRiseBase, erodedCache);
    if (direct) {
      return preferSlimmerCandidate(
        base,
        direct,
        floors,
        config,
        road,
        highRiseBase,
        maximumInset,
        minDimension,
        erodedCache,
      );
    }
    let previous = minimumInset;
    let upper: number | null = null;
    let insetM = minimumInset;
    for (let step = 0; step < 64; step += 1) {
      insetM = Math.min(maximumInset, insetM * 1.25 + 0.01);
      if (insetM <= previous) break;
      if (trySlenderAtInset(base, insetM, floors, config, road, highRiseBase, erodedCache)) {
        upper = insetM;
        break;
      }
      previous = insetM;
    }
    if (upper === null) continue;
    let lower = previous;
    let high = upper;
    for (let iteration = 0; iteration < 26; iteration += 1) {
      const middle = (lower + high) / 2;
      if (trySlenderAtInset(base, middle, floors, config, road, highRiseBase, erodedCache)) high = middle;
      else lower = middle;
    }
    let rounded = Math.ceil(high * 1000) / 1000;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const candidate = trySlenderAtInset(base, rounded, floors, config, road, highRiseBase, erodedCache);
      if (candidate) {
        return preferSlimmerCandidate(
          base,
          candidate,
          floors,
          config,
          road,
          highRiseBase,
          maximumInset,
          minDimension,
          erodedCache,
        );
      }
      rounded += 0.001;
      if (rounded > maximumInset + 0.05) break;
    }
  }
  return null;
}

function preferSlimmerCandidate(
  base: readonly Polygon2[],
  candidate: CandidateDraft,
  floors: number,
  config: ScreeningConfig,
  road: RoadFrame,
  highRiseBase: boolean,
  maximumInset: number,
  minDimension: number,
  erodedCache?: Map<number, ErodedCacheEntry>,
): CandidateDraft {
  const preferredExtra = Math.min(3, Math.max(1, minDimension * 0.02));
  for (const extra of [preferredExtra, preferredExtra / 2, 0.5]) {
    const insetM = candidate.insetM + extra;
    if (insetM > maximumInset) continue;
    const slimmer = trySlenderAtInset(base, insetM, floors, config, road, highRiseBase, erodedCache);
    if (slimmer) return slimmer;
  }
  return candidate;
}

function budgetMaxGfa(plates: readonly PlateDraft[], config: ScreeningConfig): number {
  if (plates.length === 0) return 0;
  let largestPlateAreaM2 = 0;
  for (const plate of plates) {
    if (plate.areaM2 > largestPlateAreaM2) largestPlateAreaM2 = plate.areaM2;
  }
  if (largestPlateAreaM2 <= MIN_AREA_M2) return 0;
  const osrFraction = config.requiredOsrPercent / 100;
  const landOpenSpaceFootprintCapM2 = (1 - config.minimumOpenSpaceRatio) * config.plotAreaM2;
  const farBudgetM2 = config.farMax * config.plotAreaM2;
  let maximum = 0;
  for (let floors = 1; floors <= plates.length; floors += 1) {
    const osrFootprintCap = osrFraction > 0 ? config.plotAreaM2 / (1 + osrFraction * floors) : Number.POSITIVE_INFINITY;
    const footprintCap = Math.min(
      largestPlateAreaM2,
      config.coverageRatio * config.plotAreaM2,
      landOpenSpaceFootprintCapM2,
      osrFootprintCap,
    );
    if (footprintCap <= MIN_AREA_M2) continue;
    const gfaM2 = Math.min(floors * footprintCap, farBudgetM2);
    if (gfaM2 > maximum) maximum = gfaM2;
  }
  return Math.max(0, Math.min(maximum, farBudgetM2));
}

function plateToFloorPlate(plate: PlateDraft): FloorPlate {
  return {
    level: plate.level,
    elevationM: plate.elevationM,
    heightM: plate.heightM,
    polygons: plate.polygons,
    areaM2: plate.areaM2,
  };
}

function schemeFindings(
  scenario: Scenario,
  metrics: SchemeMetrics,
  config: ScreeningConfig,
  highRiseBase: boolean,
): Finding[] {
  const planSources =
    config.zoneApplied !== 'none'
      ? cite(scenario, RULE_SOURCE_ZONE_SERVICE, RULE_SOURCE_PLAN)
      : cite(scenario, RULE_SOURCE_PLAN);
  const openSpaceSources = cite(scenario, RULE_SOURCE_MR33, RULE_SOURCE_BMA);
  const highRiseSources = cite(scenario, RULE_SOURCE_MR33, RULE_SOURCE_BMA);
  const farLimitM2 = config.farMax * config.plotAreaM2;
  const highRiseTriggered =
    config.highRiseThresholdM > 0 &&
    metrics.heightM + numericTolerance(config.highRiseThresholdM) >= config.highRiseThresholdM;
  const roadBandFrontSetbackM = config.roadSetbackFromCentrelineM;
  const roadBoundaryHighRiseSetbackM = config.roadWidthM / 2 + config.highRiseSetbackM;
  const roadSideAppliedSetbackM = Math.max(roadBandFrontSetbackM, roadBoundaryHighRiseSetbackM);
  const findings: Finding[] = [
    makeFinding(
      'far',
      'Floor area ratio',
      atMost(metrics.far, config.farMax) ? 'pass' : 'fail',
      metrics.far,
      config.farMax,
      'ratio',
      'at-most',
      `Modeled FAR ${format(metrics.far, 3)} uses GFA ${format(metrics.grossFloorAreaM2, 1)} m² divided by plot area ${format(metrics.plotAreaM2, 1)} m². ${config.zoneApplied !== 'none' ? `The applied ${config.zoneLabel} plan-zone limit is ${format(config.farMax, 3)}.` : `The selected profile limit is ${format(config.farMax, 3)}.`}`, 
      planSources,
    ),
    makeFinding(
      'osr',
      'Open space ratio',
      atLeast(metrics.osrPercent, config.requiredOsrPercent) ? 'pass' : 'fail',
      metrics.osrPercent,
      config.requiredOsrPercent,
      '%',
      'at-least',
      `Open space ${format(metrics.openSpaceM2, 1)} m² divided by GFA ${format(metrics.grossFloorAreaM2, 1)} m² gives OSR ${format(metrics.osrPercent, 2)}%. ${config.zoneApplied !== 'none' ? `The applied ${config.zoneLabel} zoning OSR floor is ${format(config.requiredOsrPercent, 2)}%` : `The zoning OSR floor is ${format(config.requiredOsrPercent, 2)}%`}; the denominator is GFA, not plot area.`,
      planSources,
    ),
    makeFinding(
      'land-open-space',
      'Land-area open space',
      atLeast(metrics.openSpaceM2 / metrics.plotAreaM2, config.minimumOpenSpaceRatio) ? 'pass' : 'fail',
      metrics.openSpaceM2 / metrics.plotAreaM2,
      config.minimumOpenSpaceRatio,
      'ratio',
      'at-least',
      `Open space ${format(metrics.openSpaceM2, 1)} m² is ${format((100 * metrics.openSpaceM2) / metrics.plotAreaM2, 2)}% of the ${format(metrics.plotAreaM2, 1)} m² land area. The building-control land-area minimum is ${format(100 * config.minimumOpenSpaceRatio, 2)}%. This test is separate from the ${format(config.requiredOsrPercent, 2)}% GFA-based OSR test.`,
      openSpaceSources,
    ),
    makeFinding(
      'coverage',
      'Ground coverage',
      // Informational, not a test. The candidate search erodes the footprint
      // until the program cap holds, so the rendered ratio never exceeds the
      // cap and equals it whenever the cap binds: 0.6x <= 0.6x on screen.
      'pass',
      metrics.footprintAreaM2 / metrics.plotAreaM2,
      null,
      'ratio',
      'informational',
      `The rendered scheme covers ${format(metrics.footprintAreaM2, 1)} m², ${format((100 * metrics.footprintAreaM2) / metrics.plotAreaM2, 2)}% of the ${format(metrics.plotAreaM2, 1)} m² plot. The program coverage cap is ${format(100 * config.coverageRatio, 2)}% (${format(config.coverageRatio * metrics.plotAreaM2, 1)} m²); the candidate search erodes the footprint until the cap holds, so this row states the cap the model applied, not a test that could fail.`,
      [SOURCE_PROGRAM],
    ),
    makeFinding(
      'gfa-ledger',
      'GFA floor ledger',
      atMost(metrics.grossFloorAreaM2, farLimitM2) ? 'pass' : 'fail',
      metrics.grossFloorAreaM2,
      farLimitM2,
      'm²',
      'at-most',
      `GFA is the exact sum of the ${metrics.floors} rendered floor plate(s), each at least ${MIN_USABLE_PLATE_AREA_M2} m² of usable area: ${format(metrics.grossFloorAreaM2, 1)} m². These plates are the height-envelope plates eroded until the rendered scheme satisfies the program coverage, FAR, and open-space budgets, so this ledger is deliberately smaller than the geometric envelope ledger wherever those budgets bind. The FAR budget is ${format(farLimitM2, 1)} m².`,
      [...planSources, SOURCE_BUDGET],
    ),
    makeFinding(
      'floor-count',
      'Rendered floor count',
      /*
       * The target is a floor, not a ceiling. Testing delivered <= requested
       * made every shortfall a pass: a 30-floor request that returned 7 read
       * as "7 <= 30 PASS", which is the one outcome the reader most needs to
       * be told about. The honest test is whether the program was delivered.
       */
      atLeast(metrics.floors, config.targetFloors) ? 'pass' : 'fail',
      metrics.floors,
      config.targetFloors,
      'count',
      'at-least',
      metrics.floors >= config.targetFloors
        ? `The scheme renders ${countOf(metrics.floors, 'floor plate')}, meeting the program target of ${config.targetFloors}. A counted storey holds at least ${MIN_USABLE_PLATE_AREA_M2} m² of usable plate.`
        /*
         * Scoped to this candidate, never to the site. Saying "this site
         * allows 7 storeys" put the panel in direct contradiction with the
         * card beside it, which reached 29 floors on a slender footprint:
         * a different massing meets a different part of the envelope.
         */
        : `You asked for ${countOf(config.targetFloors, 'storey', 'storeys')}; this concept delivers ${
            metrics.floors === 0 ? 'none' : countOf(metrics.floors, 'storey', 'storeys')
          }. ${
            config.floorLimitReason
              /*
               * With the height cap, the high-rise gate and the safety limit
               * all ruled out up front, the road-height plane is the only
               * remaining height constraint, and it is the usual answer on a
               * Silom frontage. Say so with the numbers that produced it.
               */
              ?? `Upper floors are cut back by the road-height plane, which allows ${
                format(config.roadHeightSlope, 1)
              }× the ${format(config.roadWidthM, 1)} m road width measured from the frontage; this footprint runs out of plate above ${
                format(metrics.heightM, 1)
              } m.`
          } A top plate the height plane leaves below ${MIN_USABLE_PLATE_AREA_M2} m² of usable area is a spike, not a storey, so it never counts toward the delivered total.`,
      [SOURCE_PROGRAM, SOURCE_BUDGET],
    ),
    makeFinding(
      'height-plane',
      'Road-height plane',
      'pass',
      config.roadHeightSlope,
      null,
      'ratio',
      'informational',
      `Height at each plate is limited to ${format(config.roadHeightSlope, 3)} x the perpendicular distance to the opposite road-reserve boundary. The cut uses each floor TOP elevation, not the centreline.`,
      cite(scenario, RULE_SOURCE_MR55, RULE_SOURCE_BMA),
    ),
  ];
  if (config.absoluteHeightM === null) {
    findings.push(
      makeFinding(
        'height-cap',
        'Absolute height cap',
        'pass',
        metrics.heightM,
        null,
        'm',
        'informational',
        `The scheme is ${format(metrics.heightM, 1)} m high. The selected profile has no absolute height cap.`,
        planSources,
      ),
    );
  } else {
    findings.push(
      makeFinding(
        'height-cap',
        'Absolute height cap',
        atMost(metrics.heightM, config.absoluteHeightM) ? 'pass' : 'fail',
        metrics.heightM,
        config.absoluteHeightM,
        'm',
        'at-most',
        `The scheme is ${format(metrics.heightM, 1)} m high against an absolute cap of ${format(config.absoluteHeightM, 1)} m.`,
        planSources,
      ),
    );
  }
  if (highRiseTriggered) {
    findings.push(
      makeFinding(
        'high-rise-road-width',
        'High-rise road width',
        atLeast(config.roadWidthM, config.highRiseMinimumRoadWidthM) ? 'pass' : 'fail',
        config.roadWidthM,
        config.highRiseMinimumRoadWidthM,
        'm',
        'at-least',
        `The scheme height ${format(metrics.heightM, 1)} m reaches the ${format(config.highRiseThresholdM, 1)} m high-rise threshold. The facing road width is ${format(config.roadWidthM, 1)} m; the configured minimum is ${format(config.highRiseMinimumRoadWidthM, 1)} m.`,
        highRiseSources,
      ),
    );
    findings.push(
      makeFinding(
        'high-rise-setback',
        'High-rise all-round setback',
        highRiseBase ? 'pass' : 'fail',
        Math.max(config.sideSetbackM, config.highRiseSetbackM),
        null,
        'm',
        // Informational, not a test. The engine applies max(side, highRise), so
        // comparing that against highRiseSetbackM is true by construction and
        // reporting it as a passed check claimed verification that never ran.
        'informational',
        `The high-rise base applies ${format(Math.max(config.sideSetbackM, config.highRiseSetbackM), 2)} m all-round from land boundaries: the larger of the ${format(config.sideSetbackM, 2)} m side setback and the configured ${format(config.highRiseSetbackM, 2)} m high-rise setback. The engine applies the larger of the two setbacks, so this states what was applied rather than testing it.`,
        highRiseSources,
      ),
      makeFinding(
        'high-rise-road-edge-setback',
        'High-rise public-road boundary setback',
        // Informational, not a test. The model applies the larger of the
        // road-band front setback and the road-boundary condition, and the
        // band setback is the smaller one for every road band, so comparing
        // the max against either condition is true for every input and
        // rendered as 11.3 >= 11.3 on the Silom study.
        'pass',
        roadSideAppliedSetbackM,
        null,
        'm',
        'informational',
        `On the road side the model applies ${format(roadSideAppliedSetbackM, 2)} m from the road centreline: the larger of the ${format(roadBandFrontSetbackM, 2)} m road-band front setback and the ${format(roadBoundaryHighRiseSetbackM, 2)} m high-rise public-road boundary condition (half of the ${format(config.roadWidthM, 1)} m road width plus the ${format(config.highRiseSetbackM, 2)} m high-rise setback). Because the applied distance is the larger condition by construction, this row states the applied geometry, not a test that could fail.`,
        highRiseSources,
      ),
    );
  } else {
    findings.push(
      makeFinding(
        'high-rise-trigger',
        'High-rise threshold',
        atMost(metrics.heightM, config.highRiseThresholdM) ? 'pass' : 'fail',
        metrics.heightM,
        config.highRiseThresholdM,
        'm',
        'at-most',
        `The scheme height ${format(metrics.heightM, 1)} m is below the ${format(config.highRiseThresholdM, 1)} m high-rise threshold; the high-rise all-round condition is not triggered.`,
        highRiseSources,
      ),
    );
  }
  return findings;
}

function makeScheme(
  scenario: Scenario,
  index: number,
  name: string,
  description: string,
  candidate: CandidateDraft,
  config: ScreeningConfig,
): Scheme {
  const findings = schemeFindings(scenario, candidate.metrics, config, candidate.highRiseBase);
  /*
   * A storey cut into separate pieces is still counted, but the reader has to
   * be told: the floor plate ledger sums islands that no stair or corridor on
   * this model connects. The row names the first level where the split starts
   * and how many islands that storey has, so the count can be checked against
   * the plan instead of being a silent property of the geometry.
   */
  const split = candidate.plates.find((plate) => plate.polygons.length >= 2);
  if (split) {
    findings.push(
      makeFinding(
        'plate-separated',
        'Floor plate separation',
        'unknown',
        split.polygons.length,
        null,
        'count',
        'informational',
        `From level ${split.level} this concept's floor plate is not one piece: the road-height plane cuts that storey into ${countOf(split.polygons.length, 'island')}. Each island is gated on its own at ${MIN_USABLE_PLATE_AREA_M2} m² before the plate is summed, so no group of slivers is booked as a storey. Circulation between islands above ground is not modelled, and a lease or a fire strategy has to treat each island separately.`,
        [SOURCE_GEOMETRY],
      ),
    );
  }
  const hasFailure = findings.some(
    (finding) => finding.status === 'fail' && !PROGRAM_CHECK_IDS.has(finding.id),
  );
  return {
    id: `${scenario.id}-scheme-${index === 0 ? 'a' : 'b'}`,
    name,
    description,
    floors: candidate.plates.map(plateToFloorPlate),
    metrics: candidate.metrics,
    findings,
    // A numeric candidate is not a verified assessment. The same omitted legal
    // coverage applies when a consumer reads an individual exported scheme.
    verdict: hasFailure ? 'noncompliant' : 'indeterminate',
  };
}

function groundKey(candidate: CandidateDraft): string {
  const first = candidate.plates[0];
  return first ? polygonSetKey(first.polygons) : '';
}

function massingKey(candidate: CandidateDraft): string {
  return candidate.plates
    .map((plate) => `${plate.level}:${polygonSetKey(plate.polygons)}`)
    .join('|');
}

export function evaluateScenario(scenario: Scenario): Assessment {
  const configErrors = configReasons(scenario);
  const projected = projectPlot(scenario);
  const localPlot = projected.polygon;
  const normalizedPlot = localPlot ? normalizePolygon(localPlot) : null;
  /*
   * Validate and fingerprint the normalized ring, never the raw one.
   *
   * Winding and start vertex are representation, not geometry. Validating the
   * raw ring made them matter: the collinearity test divides by the length of
   * each consecutive edge, so on a sub-millimetre edge it is badly conditioned,
   * and reversing the ring re-pairs which vertex is the base. The same plot
   * came back valid in one direction and degenerate in the other. Normalizing
   * first collapses both directions onto one canonical ring, so the triples
   * tested are identical either way.
   *
   * The fingerprint had the same fault for a narrower reason: an invalid plot
   * fell back to hashing the raw ring, so one geometry produced two
   * fingerprints depending on how the caller happened to wind it.
   */
  const canonicalPlot = normalizedPlot ?? localPlot;
  const validation = canonicalPlot
    ? validatePolygon(canonicalPlot, {
        rejectCollinear: true,
        requirePositiveNetArea: true,
      })
    : null;
  let fingerprint: string;
  try {
    fingerprint = fingerprintInput(scenario, canonicalPlot, ENGINE_VERSION);
  } catch {
    fingerprint = 'fnv1a64:0000000000000000';
  }
  if (!localPlot) {
    const finding = makeFinding(
      'plot-validity',
      'Plot geometry validity',
      'fail',
      null,
      3,
      'count',
      'at-least',
      projected.error ?? 'Plot could not be projected to local metre coordinates.',
      [SOURCE_GEOMETRY, SOURCE_PROJECTION],
    );
    return infeasibleAssessment(
      scenario,
      fingerprint,
      { outer: [], holes: [] },
      0,
      [projected.error ?? 'Plot projection failed.'],
      [finding],
    );
  }
  if (!validation || !validation.valid) {
    const finding = makeFinding(
      'plot-validity',
      'Plot geometry validity',
      'fail',
      localPlot.outer.length,
      3,
      'count',
      'at-least',
      `The plot ring is not a valid simple polygon: ${(validation?.reasons ?? ['Validation failed.']).join(' ')}`,
      [SOURCE_GEOMETRY],
    );
    return infeasibleAssessment(
      scenario,
      fingerprint,
      localPlot,
      0,
      ['The plot is invalid and is not repaired. Correct the input geometry before assessment.'],
      [finding],
      validation?.reasons ?? [],
    );
  }
  const plot = normalizedPlot ?? normalizePolygon(localPlot);
  const plotAreaM2 = polygonArea(plot);
  /*
   * Zone resolution against the cached published plan polygons. The plot
   * polygon is tested, not only its centroid, so a plot that straddles zones
   * is reported instead of silently inheriting one zone's numbers, and a plot
   * near a zone edge gets the boundary-precision caution.
   */
  const zoneFrameMatches = frameCheck(scenario.rules, scenario.origin);
  const zoneResolution = resolvePlotZone({
    plot,
    plotAreaM2,
    rules: scenario.rules,
    frameMatches: zoneFrameMatches,
  });
  const zoneNumbers = effectiveZoneNumbers({ rules: scenario.rules, resolution: zoneResolution });
  const zoneLabel =
    zoneResolution.kind === 'single'
      ? zoneResolution.zone.zoneCode
      : zoneResolution.kind === 'straddling'
        ? `strictest of ${zoneResolution.overlaps.map((overlap) => overlap.zone.zoneCode).join(' + ')}`
        : zoneNumbers.applied === 'fallback'
          ? `${scenario.rules.zoneDetermination?.fallback?.zoneCode ?? scenario.rules.zoneCode} (fallback)`
          : scenario.rules.zoneCode;
  const narration = zoneNarration({ scenario, resolution: zoneResolution });
  if (configErrors.length > 0) {
    const finding = makeFinding(
      'config-validity',
      'Scenario configuration validity',
      'fail',
      null,
      null,
      'none',
      'informational',
      `The scenario configuration is incomplete or inconsistent: ${configErrors.join(' ')}`,
      [SOURCE_GEOMETRY, SOURCE_BUDGET],
    );
    return infeasibleAssessment(
      scenario,
      fingerprint,
      plot,
      plotAreaM2,
      ['The scenario configuration is invalid; no massing candidate was evaluated.', ...configErrors],
      [finding],
    );
  }

  const ruleSourceIds = allRuleSourceIds(scenario);
  const ruleFindings = evidenceFindings(scenario, ruleSourceIds, narration.evidence);
  const roadResult = makeRoadFrame(scenario.road.a, scenario.road.b, scenario.road.widthM, plot, scenario.origin);
  if (!roadResult.ok) {
    const finding = makeFinding(
      'road-frontage',
      'Facing road frontage',
      'fail',
      null,
      null,
      'none',
      'informational',
      roadResult.reason,
      [SOURCE_ROAD, SOURCE_ROAD_INPUT],
    );
    return infeasibleAssessment(
      scenario,
      fingerprint,
      plot,
      plotAreaM2,
      [roadResult.reason],
      [finding],
    );
  }
  const road = roadResult.frame;
  const use: BuildingUse = scenario.program.use;
  const farMax = zoneNumbers.farMax;
  const requiredOsrPercent = zoneNumbers.osrMinPercent;
  const absoluteHeightM = zoneNumbers.absoluteHeightM;
  const config: ScreeningConfig = {
    plotAreaM2,
    floorHeightM: scenario.program.floorHeightM,
    targetFloors: scenario.program.targetFloors,
    coverageRatio: scenario.program.coverageRatio,
    requiredOsrPercent,
    minimumOpenSpaceRatio: scenario.rules.minimumOpenSpaceRatio[use],
    farMax,
    absoluteHeightM,
    zoneLabel,
    zoneApplied: zoneNumbers.applied,
    highRiseThresholdM: scenario.rules.highRise.thresholdM,
    highRiseMinimumRoadWidthM: scenario.rules.highRise.minimumRoadWidthM,
    highRiseSetbackM: scenario.rules.highRise.setbackM,
    sideSetbackM: scenario.rules.sideSetbackM,
    roadWidthM: scenario.road.widthM,
    roadSetbackFromCentrelineM: road.setbackFromCentrelineM,
    roadHeightSlope: scenario.rules.roadHeightSlope,
    floorLimitReason: null,
  };

  const lowBase = buildBaseRegion(plot, scenario.rules.sideSetbackM, road);
  if (lowBase.length === 0) {
    const finding = makeFinding(
      'buildable-area',
      'Buildable area after setbacks',
      'fail',
      0,
      MIN_AREA_M2,
      'm²',
      'at-least',
      `The side setback of ${format(scenario.rules.sideSetbackM, 2)} m and the road frontage setback of ${format(road.setbackFromCentrelineM, 2)} m leave no positive buildable region.`,
      [SOURCE_GEOMETRY, SOURCE_ROAD, ...cite(scenario, RULE_SOURCE_MR55, RULE_SOURCE_BMA)],
    );
    return infeasibleAssessment(
      scenario,
      fingerprint,
      plot,
      plotAreaM2,
      ['The setback geometry collapses the plot; no zero-height or fabricated tower is created.'],
      [finding],
    );
  }
  const buildableAreaM2 = polygonsArea(lowBase);
  if (buildableAreaM2 <= MIN_AREA_M2) {
    const finding = makeFinding(
      'buildable-area',
      'Buildable area after setbacks',
      'fail',
      buildableAreaM2,
      MIN_AREA_M2,
      'm²',
      'at-least',
      'The setback geometry leaves zero or near-zero usable area.',
      [SOURCE_GEOMETRY, SOURCE_ROAD, ...cite(scenario, RULE_SOURCE_MR55, RULE_SOURCE_BMA)],
    );
    return infeasibleAssessment(
      scenario,
      fingerprint,
      plot,
      plotAreaM2,
      ['The buildable area collapsed; no candidate can be rendered.'],
      [finding],
    );
  }

  const warnings = baseWarnings(scenario, zoneLabel);
  warnings.push(...narration.warnings);
  if (scenario.rules.zoneAreas && scenario.rules.zoneAreas.length > 0 && !zoneFrameMatches) {
    warnings.push(
      'The rule profile carries published plan zone polygons, but their local frame origin does not match the scenario origin, so the published zone lookup was not applied. The profile numbers are used untrusted.',
    );
  }
  if (farMax === 0 && zoneNumbers.applied !== 'none') {
    warnings.push(
      `The resolved zone sets FAR 0, so no gross floor area is permitted by the plan row; no candidate can satisfy the budget.`,
    );
  }
  const nearestSignedRoadDistanceM = Math.min(
    ...plot.outer.map((point) => road.signedInteriorDistance(point)),
  );
  const plotInsideRoadReserve = nearestSignedRoadDistanceM < road.widthM / 2 - COORD_EPS_M;
  if (plotInsideRoadReserve) {
    warnings.push(
      `Part of the plot lies inside the ${format(road.widthM, 1)} m road reserve. Frontage and road-reserve geometry are not verified, but the high-rise public-road boundary setback is still applied.`,
    );
  }
  const targetFloors = Math.max(0, Math.floor(scenario.program.targetFloors));
  const safetyFloors = Math.min(targetFloors, MAX_SAFETY_FLOORS);
  if (targetFloors > MAX_SAFETY_FLOORS) {
    warnings.push(
      `targetFloors ${targetFloors} exceeds the engine safety limit of ${MAX_SAFETY_FLOORS}; analysis is limited to ${MAX_SAFETY_FLOORS} floors.`,
    );
  }
  const capFloors =
    absoluteHeightM === null
      ? safetyFloors
      : Math.max(0, Math.floor((absoluteHeightM + 1e-9) / scenario.program.floorHeightM));
  if (absoluteHeightM !== null && capFloors < safetyFloors) {
    warnings.push(
      `The absolute height cap of ${format(absoluteHeightM, 1)} m limits the program to ${capFloors} floor(s) at ${format(scenario.program.floorHeightM, 2)} m per floor.`,
    );
  }
  const belowThresholdFloors = floorsBelowHeight(
    scenario.rules.highRise.thresholdM,
    scenario.program.floorHeightM,
  );
  const highRiseRoadWidthAllowed = atLeast(
    scenario.road.widthM,
    scenario.rules.highRise.minimumRoadWidthM,
  );
  const targetHeightM = targetFloors * scenario.program.floorHeightM;
  const highRiseRequested =
    targetHeightM + numericTolerance(scenario.rules.highRise.thresholdM) >=
    scenario.rules.highRise.thresholdM;
  const maxFloorsWithHighRise = Math.min(safetyFloors, capFloors);
  const lowMaxFloors = Math.min(safetyFloors, capFloors, belowThresholdFloors);

  /*
   * Name the binding rule in the reader's words. The floor count can be cut
   * by the absolute height cap, by the high-rise gate when the facing road is
   * too narrow to allow a tall building, or by the engine's own safety limit.
   * Which one it was is the first thing an architect asks.
   */
  if (capFloors < targetFloors && absoluteHeightM !== null) {
    config.floorLimitReason =
      `The ${format(absoluteHeightM, 1)} m absolute height cap allows ` +
      `${capFloors} floor(s) at ${format(scenario.program.floorHeightM, 2)} m per floor.`;
  } else if (!highRiseRoadWidthAllowed && highRiseRequested && belowThresholdFloors < targetFloors) {
    config.floorLimitReason =
      `Going above ${format(scenario.rules.highRise.thresholdM, 1)} m needs a facing road of at least ` +
      `${format(scenario.rules.highRise.minimumRoadWidthM, 1)} m; this frontage is ` +
      `${format(scenario.road.widthM, 1)} m, which holds the building to ${belowThresholdFloors} floor(s).`;
  } else if (targetFloors > MAX_SAFETY_FLOORS) {
    config.floorLimitReason =
      `The engine evaluates at most ${MAX_SAFETY_FLOORS} floors.`;
  }
  let highRisePath =
    highRiseRoadWidthAllowed &&
    highRiseRequested &&
    maxFloorsWithHighRise > belowThresholdFloors &&
    maxFloorsWithHighRise * scenario.program.floorHeightM + numericTolerance(
      scenario.rules.highRise.thresholdM,
    ) >=
      scenario.rules.highRise.thresholdM;

  const effectiveHighRiseSetback = Math.max(
    scenario.rules.sideSetbackM,
    scenario.rules.highRise.setbackM,
  );
  let highBase: Polygon2[] = [];
  if (highRisePath) {
    highBase = buildBaseRegion(
      plot,
      effectiveHighRiseSetback,
      road,
      scenario.road.widthM / 2 + scenario.rules.highRise.setbackM,
    );
    if (highBase.length === 0 || polygonsArea(highBase) <= MIN_AREA_M2) {
      highRisePath = false;
      highBase = [];
      warnings.push(
        `The high-rise all-round setback of ${format(effectiveHighRiseSetback, 2)} m, including the public-road boundary condition, collapses the buildable region; only low-rise candidates are evaluated.`,
      );
    }
  }
  if (!highRisePath && highRiseRequested && !highRiseRoadWidthAllowed) {
    warnings.push(
      `The target height ${format(targetHeightM, 1)} m requires the high-rise path, but road width ${format(scenario.road.widthM, 1)} m is below the configured minimum ${format(scenario.rules.highRise.minimumRoadWidthM, 1)} m. Floor counts are capped below the ${format(scenario.rules.highRise.thresholdM, 1)} m threshold.`,
    );
  } else if (!highRisePath && highRiseRequested) {
    warnings.push(
      `The target height ${format(targetHeightM, 1)} m reaches the high-rise threshold, but the height cap or target does not permit a high-rise path; floor counts are capped below ${format(scenario.rules.highRise.thresholdM, 1)} m.`,
    );
  }

  const envelopeMaxFloors = highRisePath ? maxFloorsWithHighRise : lowMaxFloors;
  const lowPlates = buildUniformPlates(lowBase, lowMaxFloors, config, road);
  const highPlates = highRisePath
    ? buildUniformPlates(highBase, maxFloorsWithHighRise, config, road)
    : [];
  const envelopePlates = highRisePath && highPlates.length > 0 ? highPlates : lowPlates;
  const envelope: FloorPlate[] = envelopePlates.map(plateToFloorPlate);
  const envelopeGfaM2 = envelopePlates.reduce((sum, plate) => sum + plate.areaM2, 0);
  const maxGfaM2 = Math.max(budgetMaxGfa(lowPlates, config), budgetMaxGfa(highPlates, config));

  if (envelopeMaxFloors < 1) {
    const finding = makeFinding(
      'height-cap',
      'Usable floor height',
      'fail',
      0,
      scenario.program.floorHeightM,
      'm',
      'at-least',
      `No floor can be rendered within the height cap, high-rise gate, or target floor count. The first floor would need ${format(scenario.program.floorHeightM, 2)} m.`,
      [SOURCE_GEOMETRY, SOURCE_BUDGET, ...cite(scenario, RULE_SOURCE_PLAN)],
    );
    return infeasibleAssessment(
      scenario,
      fingerprint,
      plot,
      plotAreaM2,
      warnings,
      [finding],
      ['No positive, legally gated floor exists; a zero-height tower is not fabricated.'],
      // Only the height cap failed. The region is still buildable, and the plan
      // view has to keep showing it or the user cannot see what bound them.
      lowBase,
    );
  }

  const footprintFirst = findFootprintFirstCandidate(lowBase, lowMaxFloors, config, road, lowPlates);
  const slenderBase = highRisePath ? highBase : lowBase;
  const slenderMaxFloors = highRisePath ? maxFloorsWithHighRise : lowMaxFloors;
  const slenderReachableFloors = highRisePath ? highPlates.length : lowPlates.length;
  let slender = findSlenderCandidate(
    slenderBase,
    slenderMaxFloors,
    config,
    road,
    highRisePath,
    slenderReachableFloors,
  );
  if (footprintFirst && slender && groundKey(footprintFirst) === groundKey(slender)) {
    warnings.push('The second candidate matched the first footprint, so it was discarded instead of fabricating a duplicate.');
    slender = null;
  }
  if (footprintFirst && slender && massingKey(footprintFirst) === massingKey(slender)) {
    warnings.push('The second candidate matched the first massing, so it was discarded instead of fabricating a duplicate.');
    slender = null;
  }

  const schemes: Scheme[] = [];
  if (footprintFirst) {
    schemes.push(
      makeScheme(
        scenario,
        schemes.length,
        'Broad footprint',
        `${footprintFirst.metrics.floors} storeys with broad floor plates inside the study boundary. Upper levels step back where the road-height plane requires it. Floor area and open space follow the selected reference limits.`,
        footprintFirst,
        config,
      ),
    );
  }
  if (slender) {
    schemes.push(
      makeScheme(
        scenario,
        schemes.length,
        'Slender footprint',
        `${slender.metrics.floors} storeys on a smaller footprint, leaving more open space at ground level. Upper levels follow the road-height plane; the floor ledger records the resulting area.`,
        slender,
        config,
      ),
    );
  }

  if (schemes.length < 2) {
    warnings.push(
      `Only ${schemes.length} distinct positive candidate${schemes.length === 1 ? '' : 's'} could be generated. The engine does not duplicate a candidate to meet a display count.`,
    );
  }
  if (footprintFirst?.insetM && footprintFirst.insetM > 0) {
    warnings.push(
      `The footprint-first candidate needed an extra ${format(footprintFirst.insetM, 2)} m inward inset because the full base footprint exceeded a coverage, FAR, land-open-space, or OSR budget.`,
    );
  }
  if (lowBase.length > 1) {
    warnings.push(
      `The buildable region is disconnected into ${lowBase.length} parts. Each part is available to the same scheme; no connecting structure is invented.`,
    );
  }
  // The high-rise setback can split a region the low-rise setback left whole,
  // and the high-rise path is what the slender candidate builds on.
  if (highRisePath && highBase.length > 1) {
    warnings.push(
      `The high-rise buildable region is disconnected into ${highBase.length} parts. Each part is available to the same scheme; no connecting structure is invented.`,
    );
  }
  if (roadResult.touchesCentreline) {
    warnings.push(
      'At least one plot vertex lies on the road centreline. Road reserve overlap inside the plot is not modeled.',
    );
  }
  if (highRisePath) {
    warnings.push(
      `The high-rise path applies ${format(effectiveHighRiseSetback, 2)} m all-round from land boundaries, at least ${format(scenario.road.widthM / 2 + scenario.rules.highRise.setbackM, 2)} m from the road centreline to the public-road boundary side, and requires a road width of at least ${format(scenario.rules.highRise.minimumRoadWidthM, 1)} m; the input width is ${format(scenario.road.widthM, 1)} m.`,
    );
  }
  const nearestRoadDistanceM = Math.min(
    ...plot.outer.map((point) => distanceToRoadSegmentM(road, point)),
  );
  if (nearestRoadDistanceM > Math.max(scenario.road.widthM * 2, 30)) {
    warnings.push(
      `The plot is ${format(nearestRoadDistanceM, 1)} m from the finite road segment. Frontage adjacency is not verified; the straight centreline is still used for setback screening.`,
    );
  }
  if (envelopeGfaM2 > maxGfaM2 + numericTolerance(maxGfaM2)) {
    warnings.push(
      `The geometric envelope floor ledger (${format(envelopeGfaM2, 1)} m²) is larger than the coupled FAR/OSR budget (${format(maxGfaM2, 1)} m²). Candidates are limited by the budget, not by the raw envelope.`,
    );
  }
  warnings.push(
    `The coupled budget upper bound is ${format(maxGfaM2, 1)} m². It assumes a uniform footprint per floor within the target floor count, applies FAR, coverage, the land-area open-space test, and the GFA-based OSR test, and considers both legal low-rise and high-rise bases. It is not a rendered design or an entitlement.`,
  );
  if (scenario.rules.status !== 'verified') {
    warnings.push(
      `The selected rule profile status is "${scenario.rules.status}". It remains a screening input and is not activated as verified law by this assessment.`,
    );
  }

  const findings: Finding[] = [
    makeFinding(
      'plot-validity',
      'Plot geometry validity',
      'pass',
      plot.outer.length,
      3,
      'count',
      'at-least',
      `The plot ring has ${plot.outer.length} vertices, finite projectable coordinates, no repeated or collinear degeneracy, no self-intersection, and positive area.`,
      [SOURCE_GEOMETRY, SOURCE_PROJECTION],
    ),
    makeFinding(
      'plot-area',
      'Plot area',
      'pass',
      plotAreaM2,
      null,
      'm²',
      'informational',
      `Net plot area is ${format(plotAreaM2, 1)} m², measured in local EPSG:32647 metres after projection.`,
      [SOURCE_GEOMETRY, SOURCE_PROJECTION],
    ),
    makeFinding(
      'road-frontage',
      'Facing road frontage',
      'pass',
      road.setbackFromCentrelineM,
      null,
      'm',
      'informational',
      `The plot lies on one side of the straight road centreline. The applied reference front setback is ${format(road.setbackFromCentrelineM, 2)} m from the centreline for a ${format(scenario.road.widthM, 1)} m road. Corners and multiple roads are not modeled.`,
      [SOURCE_ROAD, SOURCE_ROAD_INPUT, ...cite(scenario, RULE_SOURCE_BMA, RULE_SOURCE_MR55)],
    ),
    makeFinding(
      'road-reserve-overlap',
      'Road reserve overlap',
      plotInsideRoadReserve ? 'unknown' : 'pass',
      nearestSignedRoadDistanceM,
      road.widthM / 2,
      'm',
      'at-least',
      plotInsideRoadReserve
        ? `The nearest plot vertex is ${format(nearestSignedRoadDistanceM, 2)} m from the centreline, inside the ${format(road.widthM / 2, 2)} m half-reserve. Frontage and reserve overlap are not verified.`
        : `The nearest plot vertex is ${format(nearestSignedRoadDistanceM, 2)} m from the centreline, outside the ${format(road.widthM / 2, 2)} m half-reserve.`,
      [SOURCE_ROAD, SOURCE_ROAD_INPUT, ...cite(scenario, RULE_SOURCE_BMA, RULE_SOURCE_MR55)],
    ),
    makeFinding(
      'buildable-area',
      'Buildable area after side and road setbacks',
      'pass',
      buildableAreaM2,
      MIN_AREA_M2,
      'm²',
      'at-least',
      `The low-rise buildable region after the ${format(scenario.rules.sideSetbackM, 2)} m side setback and ${format(road.setbackFromCentrelineM, 2)} m road-centreline setback has ${format(buildableAreaM2, 1)} m² in ${lowBase.length} part(s).`,
      [SOURCE_GEOMETRY, SOURCE_ROAD, ...cite(scenario, RULE_SOURCE_MR55, RULE_SOURCE_BMA)],
    ),
    makeFinding(
      'max-gfa',
      'Coupled FAR/OSR GFA budget',
      // The coupled budget is clamped to the FAR allowance inside the budget
      // model, so comparing the two can never fail and shows the same number
      // twice whenever FAR binds: 18,901.3 <= 18,901.3 on the Silom study.
      'pass',
      maxGfaM2,
      null,
      'm²',
      'informational',
      `Coupled budget maximum GFA is ${format(maxGfaM2, 1)} m². It is bounded by FAR, coverage, land-area open space, the GFA-based OSR, ${format(scenario.program.targetFloors, 0)} target floor(s), the height cap, and the high-rise gate. The pure FAR allowance is ${format(farMax * plotAreaM2, 1)} m²; the coupled budget is capped by it, so this row states both budgets rather than testing the smaller one against the larger.`,
      [SOURCE_BUDGET, ...cite(scenario, RULE_SOURCE_PLAN)],
    ),
    makeFinding(
      'envelope-gfa',
      'Geometric envelope floor ledger',
      'pass',
      envelopeGfaM2,
      null,
      'm²',
      'informational',
      `The geometric envelope ledger sums the ${envelope.length} height-envelope floor plate(s): the setback buildable region cut only by the 2:1 road-height plane at each floor TOP, ${format(envelopeGfaM2, 1)} m² in total. It deliberately excludes every program budget (coverage, FAR, and OSR), so it differs from a rendered scheme's GFA floor ledger, which sums the same plates after those budgets; a plate below ${MIN_USABLE_PLATE_AREA_M2} m² of usable area is a spike, not a storey, on either ledger. It is not a lettable area or an entitlement.`,
      [SOURCE_GEOMETRY, SOURCE_BUDGET, ...cite(scenario, RULE_SOURCE_PLAN)],
    ),
    makeFinding(
      'candidate-count',
      'Distinct feasible candidates',
      schemes.length >= 2 ? 'pass' : 'unknown',
      schemes.length,
      2,
      'count',
      'at-least',
      `${schemes.length} distinct feasible candidate(s) are included. The engine does not fabricate duplicates when a second distinct shape is not possible.`,
      [SOURCE_BUDGET, SOURCE_GEOMETRY],
    ),
  ];
  if (highRiseRequested && highRiseRoadWidthAllowed && !highRisePath) {
    findings.push(
      makeFinding(
        'high-rise-gate',
        'High-rise feasibility gate',
        'fail',
        scenario.road.widthM,
        scenario.rules.highRise.minimumRoadWidthM,
        'm',
        'at-least',
        `The target height reaches the high-rise threshold, but the configured height cap or floor allocation leaves no high-rise path. The road width check alone is ${atLeast(scenario.road.widthM, scenario.rules.highRise.minimumRoadWidthM) ? 'satisfied' : 'not satisfied'}.`,
        [...cite(scenario, RULE_SOURCE_MR33), SOURCE_GEOMETRY],
      ),
    );
  } else if (highRiseRequested && !highRiseRoadWidthAllowed) {
    findings.push(
      makeFinding(
        'high-rise-gate',
        'High-rise feasibility gate',
        'fail',
        scenario.road.widthM,
        scenario.rules.highRise.minimumRoadWidthM,
        'm',
        'at-least',
        `The target height reaches the high-rise threshold, but road width ${format(scenario.road.widthM, 1)} m is below the configured minimum ${format(scenario.rules.highRise.minimumRoadWidthM, 1)} m. High-rise candidates are not generated.`,
        [...cite(scenario, RULE_SOURCE_MR33), SOURCE_ROAD_INPUT],
      ),
    );
  }
  findings.push(...ruleFindings);
  if (narration.resolution) findings.push(narration.resolution);

  const maxRenderedGfaM2 = schemes.reduce(
    (maximum, scheme) => Math.max(maximum, scheme.metrics.grossFloorAreaM2),
    0,
  );
  /*
   * The extra-large triggers screen the site, so they take the largest floor
   * area the site could carry, not the one candidate on screen. Calling that
   * "Observed GFA" put 35,082.4 m2 beside a headline of 11,341 m2 with nothing
   * to reconcile them, so the wording now names both figures and their source.
   */
  const screeningGfaM2 = Math.max(maxRenderedGfaM2, envelopeGfaM2, maxGfaM2);
  const gfaBasis = (): string =>
    `The largest floor area this site could carry is ${format(screeningGfaM2, 1)} m², taken from the height envelope and the coupled budget rather than from a candidate; the largest candidate shown is ${format(maxRenderedGfaM2, 1)} m².`;
  const extraLargeTriggered = screeningGfaM2 >= 10_000 - 1e-6;
  const road18Triggered = screeningGfaM2 >= 30_000 - 1e-6;
  const representativeOpenSpaceM2 =
    schemes.length > 0
      ? Math.max(...schemes.map((scheme) => scheme.metrics.openSpaceM2))
      : Math.max(0, plotAreaM2 - buildableAreaM2);
  const highRiseSources = cite(scenario, RULE_SOURCE_MR33, RULE_SOURCE_BMA);
  findings.push(
    makeFinding(
      'high-rise-access-coverage',
      'High-rise access and frontage coverage',
      'unknown',
      scenario.road.widthM,
      scenario.rules.highRise.minimumRoadWidthM,
      'm',
      'at-least',
      `Road width is modeled, but MR33 clause 2 also requires at least 12 m of public-road frontage, a continuous route to another public road, and a 12 m clear access strip. Clause 3 requires a 6 m fire-access road around the building. These access, frontage, and connectivity checks are not modeled.`,
      highRiseSources,
    ),
    makeFinding(
      'extra-large-coverage',
      'Extra-large building coverage',
      'unknown',
      screeningGfaM2,
      10_000,
      'm²',
      'at-most',
      extraLargeTriggered
        ? `${gfaBasis()} That reaches the 10,000 m² extra-large trigger. The additional MR33 6 m all-round, FAR 10:1, access, and fire-access conditions for extra-large buildings are not fully modeled.`
        : `${gfaBasis()} That is below the 10,000 m² extra-large trigger now, but the extra-large building conditions are not modeled, so this legal coverage remains unknown.`,
      highRiseSources,
    ),
    makeFinding(
      'road-18m-coverage',
      'Extra-large road width coverage',
      'unknown',
      scenario.road.widthM,
      18,
      'm',
      'at-least',
      road18Triggered
        ? `${gfaBasis()} That reaches 30,000 m². MR33 clause 2 requires an 18 m road above that GFA; the profile stores a 10 m base width, so the 18 m condition is not verified.`
        : `${gfaBasis()} That is below 30,000 m² now, but the 18 m extra-large road condition is not modeled, so this legal coverage remains unknown.`,
      highRiseSources,
    ),
    makeFinding(
      'use-overlay-coverage',
      'Use and overlay coverage',
      'unknown',
      null,
      null,
      'none',
      'informational',
      `${zoneLabel} use limits, office and commercial area thresholds, hotel-room limits, BTS and road-width exceptions, L.2 road planting, L.5 flood retention, sub-area rules, and conservation overlays are not modeled. A use or overlay can make a scheme prohibited while FAR, OSR, and coverage pass.`,
      cite(scenario, RULE_SOURCE_PLAN, RULE_SOURCE_BMA),
    ),
    makeFinding(
      'permeability-coverage',
      'Permeable open-space coverage',
      'unknown',
      representativeOpenSpaceM2,
      null,
      'm²',
      'informational',
      zoneLabel.startsWith('Y.9') || scenario.rules.id === 'bkk-y9-reference'
        ? `The plan requires at least 50% of open space to be permeable for planting. The largest open space among the candidates shown is ${format(representativeOpenSpaceM2, 1)} m², so the required permeable half is ${format(0.5 * representativeOpenSpaceM2, 1)} m². Permeability is not modeled, so this row states the requirement and its derived half rather than testing them.`
        : `The largest open space among the candidates shown is ${format(representativeOpenSpaceM2, 1)} m². The plan's permeable-planting requirement for zone ${zoneLabel} is not transcribed by this profile, so the permeable share stays unknown.`,
      cite(scenario, RULE_SOURCE_PLAN),
    ),
  );
  if (schemes.length === 0) {
    findings.push(
      makeFinding(
        'candidate-feasibility',
        'Positive candidate feasibility',
        'fail',
        0,
        1,
        'count',
        'at-least',
        'No positive, budget-compliant candidate could be generated. The engine does not create a zero-height tower or a duplicate substitute.',
        [SOURCE_GEOMETRY, SOURCE_BUDGET],
      ),
    );
  }
  warnings.push(
    'Legal coverage is incomplete in this initialization. High-rise frontage, access and connectivity, fire access, the extra-large 10,000 m² trigger, the 18 m road above 30,000 m² GFA, use limits, overlays, and open-space permeability remain unverified. These gaps produce unknown findings, so the overall assessment remains indeterminate even when all supplied evidence flags are verified.',
  );

  const schemeFailure = schemes.some((scheme) => scheme.verdict === 'noncompliant');
  const targetFailure = findings.some((finding) => finding.id === 'high-rise-gate' && finding.status === 'fail');
  const unknownEvidence = findings.some((finding) => finding.status === 'unknown');
  let verdict: Assessment['verdict'];
  if (schemes.length === 0) verdict = 'infeasible';
  else if (schemeFailure) verdict = 'noncompliant';
  else if (schemes.length < 2 || targetFailure || unknownEvidence) verdict = 'indeterminate';
  else verdict = 'screening-pass';

  return {
    schemaVersion: ASSESSMENT_SCHEMA_VERSION,
    engineVersion: ENGINE_VERSION,
    inputFingerprint: fingerprint,
    plot,
    buildable: lowBase,
    envelope,
    plotAreaM2,
    maxGfaM2,
    schemes,
    findings,
    warnings,
    verdict,
  };
}
