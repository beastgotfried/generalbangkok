import type {
  BuildingUse,
  Evidence,
  LonLat,
  Point2,
  Program,
  RoadInput,
  RuleProfile,
  Scenario,
} from '@sitelens/domain';
import { unproject } from './projection';

export const ORIGIN: LonLat = [100.5, 13.75];

export function toLonLat(point: Point2): LonLat {
  return unproject(point, ORIGIN);
}

export function localRing(points: readonly Point2[]): LonLat[] {
  return points.map(toLonLat);
}

export function rectangle(width: number, height: number, offsetX = 0, offsetY = 0): Point2[] {
  return [
    { x: offsetX, y: offsetY },
    { x: offsetX + width, y: offsetY },
    { x: offsetX + width, y: offsetY + height },
    { x: offsetX, y: offsetY + height },
  ];
}

export function syntheticSource(id = 'source:synthetic-profile') {
  return {
    id,
    title: 'Synthetic test rule profile',
    publisher: 'SiteLens test fixture',
    license: 'synthetic test data, not legal evidence',
    retrievedAt: '2026-01-01',
    note: 'Synthetic fixture for engine tests only.',
  };
}

export function makeRules(overrides: Partial<RuleProfile> = {}): RuleProfile {
  const { highRise, minimumOpenSpaceRatio, ...rest } = overrides;
  return {
    id: 'test-profile',
    version: '1.0.0',
    zoneCode: 'TEST',
    title: 'Synthetic screening profile',
    status: 'verified',
    farMax: 4,
    osrMinPercent: 0,
    sideSetbackM: 2,
    absoluteHeightM: null,
    roadHeightSlope: 2,
    sources: [syntheticSource()],
    scopeNotes: ['Synthetic test profile. This is not a legal instrument.'],
    ...rest,
    highRise: {
      thresholdM: 23,
      minimumRoadWidthM: 12,
      setbackM: 6,
      ...(highRise ?? {}),
    },
    minimumOpenSpaceRatio: {
      condominium: 0,
      office: 0,
      ...(minimumOpenSpaceRatio ?? {}),
    },
  };
}

export function makeProgram(overrides: Partial<Program> = {}): Program {
  return {
    use: 'condominium',
    floorHeightM: 3,
    targetFloors: 5,
    coverageRatio: 0.6,
    ...overrides,
  };
}

export interface RoadFixtureOptions {
  a?: Point2;
  b?: Point2;
  widthM?: number;
  evidence?: Evidence;
  name?: string;
}

export interface ScenarioFixtureOptions {
  plotLocal?: Point2[];
  road?: RoadFixtureOptions;
  program?: Partial<Program>;
  rules?: Partial<RuleProfile>;
  plotEvidence?: Evidence;
  zoneEvidence?: Evidence;
  id?: string;
  siteId?: string;
  origin?: LonLat;
}

export function makeRoad(options: RoadFixtureOptions = {}): RoadInput {
  const a = options.a ?? { x: -20, y: -12 };
  const b = options.b ?? { x: 120, y: -12 };
  return {
    a: toLonLat(a),
    b: toLonLat(b),
    widthM: options.widthM ?? 12,
    evidence: options.evidence ?? 'verified',
    name: options.name ?? 'Synthetic Test Road',
  };
}

export function makeScenario(options: ScenarioFixtureOptions = {}): Scenario {
  return {
    schemaVersion: 1,
    id: options.id ?? 'fixture-scenario',
    siteId: options.siteId ?? 'fixture-site',
    origin: options.origin ?? ORIGIN,
    plot: localRing(options.plotLocal ?? rectangle(100, 80)),
    plotEvidence: options.plotEvidence ?? 'verified',
    zoneEvidence: options.zoneEvidence ?? 'verified',
    road: makeRoad(options.road),
    program: makeProgram(options.program),
    rules: makeRules(options.rules),
  };
}

export function withUse(use: BuildingUse): Partial<Program> {
  return { use };
}