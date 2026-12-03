import type { Polygon2, Scenario } from '@sitelens/domain';
import { roundTo } from './geometry';

function normalizeNumber(value: number, decimals: number): number | string {
  if (!Number.isFinite(value)) return String(value);
  return roundTo(value, decimals);
}

function stableStringify(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(value) : JSON.stringify(String(value));
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const parts: string[] = [];
    for (const key of keys) {
      const entry = record[key];
      if (entry === undefined) continue;
      parts.push(`${JSON.stringify(key)}:${stableStringify(entry)}`);
    }
    return `{${parts.join(',')}}`;
  }
  return JSON.stringify(String(value));
}

function fnv1a64(input: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = (1n << 64n) - 1n;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= BigInt(input.charCodeAt(index));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
}

export function fingerprintInput(
  scenario: Scenario,
  localPlot: Polygon2 | null,
  engineVersion: string,
): string {
  const projectedPlot = localPlot
    ? {
        outer: localPlot.outer.map((point) => [normalizeNumber(point.x, 6), normalizeNumber(point.y, 6)]),
        holes: localPlot.holes.map((hole) =>
          hole.map((point) => [normalizeNumber(point.x, 6), normalizeNumber(point.y, 6)]),
        ),
      }
    : {
        lonLat: scenario.plot.map((point) => [normalizeNumber(point[0], 9), normalizeNumber(point[1], 9)]),
      };
  const rules = scenario.rules;
  const sources = [...rules.sources]
    .map((source) => ({
      id: source.id,
      title: source.title,
      publisher: source.publisher,
      url: source.url ?? null,
      license: source.license ?? null,
      retrievedAt: source.retrievedAt ?? null,
      note: source.note ?? null,
    }))
    .sort((left, right) => left.id.localeCompare(right.id));
  const payload = {
    engineVersion,
    schemaVersion: scenario.schemaVersion,
    scenarioId: scenario.id,
    siteId: scenario.siteId,
    origin: [normalizeNumber(scenario.origin[0], 9), normalizeNumber(scenario.origin[1], 9)],
    plot: projectedPlot,
    plotEvidence: scenario.plotEvidence,
    zoneEvidence: scenario.zoneEvidence,
    road: {
      a: [normalizeNumber(scenario.road.a[0], 9), normalizeNumber(scenario.road.a[1], 9)],
      b: [normalizeNumber(scenario.road.b[0], 9), normalizeNumber(scenario.road.b[1], 9)],
      widthM: normalizeNumber(scenario.road.widthM, 6),
      evidence: scenario.road.evidence,
      name: scenario.road.name,
    },
    program: {
      use: scenario.program.use,
      floorHeightM: normalizeNumber(scenario.program.floorHeightM, 6),
      targetFloors: scenario.program.targetFloors,
      coverageRatio: normalizeNumber(scenario.program.coverageRatio, 6),
    },
    rules: {
      id: rules.id,
      version: rules.version,
      zoneCode: rules.zoneCode,
      title: rules.title,
      status: rules.status,
      farMax: normalizeNumber(rules.farMax, 6),
      osrMinPercent: normalizeNumber(rules.osrMinPercent, 6),
      sideSetbackM: normalizeNumber(rules.sideSetbackM, 6),
      absoluteHeightM:
        rules.absoluteHeightM === null ? null : normalizeNumber(rules.absoluteHeightM, 6),
      roadHeightSlope: normalizeNumber(rules.roadHeightSlope, 6),
      minimumOpenSpaceRatio: {
        condominium: normalizeNumber(rules.minimumOpenSpaceRatio.condominium, 6),
        office: normalizeNumber(rules.minimumOpenSpaceRatio.office, 6),
      },
      highRise: {
        thresholdM: normalizeNumber(rules.highRise.thresholdM, 6),
        minimumRoadWidthM: normalizeNumber(rules.highRise.minimumRoadWidthM, 6),
        setbackM: normalizeNumber(rules.highRise.setbackM, 6),
      },
      sources,
      scopeNotes: [...rules.scopeNotes],
    },
  };
  return `fnv1a64:${fnv1a64(stableStringify(payload))}`;
}