import type { LonLat, Program, Scenario, SiteContext, RuleProfile } from '@sitelens/domain';

const STORAGE_KEY = 'sitelens.study.v1';
const storageKey = (siteId: string) => `${STORAGE_KEY}:${siteId}`;
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const within = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const coordinate = (value: unknown, site: SiteContext): value is LonLat => Array.isArray(value) && value.length === 2
  && within(value[0], site.bbox[0], site.bbox[2]) && within(value[1], site.bbox[1], site.bbox[3]);

export function initialScenario(site: SiteContext, rules: RuleProfile): Scenario {
  const preset = site.presets[0];
  if (!preset) throw new Error('The context snapshot has no study boundary. Refresh the dataset.');
  return {
    schemaVersion: 1, id: preset.id, siteId: site.id, origin: site.origin,
    plot: preset.ring, plotEvidence: 'assumed', zoneEvidence: 'unknown',
    road: preset.road, program: { use: 'condominium', floorHeightM: 3.2, targetFloors: 7, coverageRatio: 0.6 }, rules,
  };
}

/** Restore only bounded editor inputs. A stored object cannot promote evidence or replace law. */
export function parseSavedStudy(raw: string | null, base: Scenario, site: SiteContext): Scenario | null {
  if (!raw) return null;
  try {
    const data: unknown = JSON.parse(raw);
    if (!record(data) || data.schemaVersion !== 1 || data.siteId !== site.id) return null;
    if (!Array.isArray(data.plot) || data.plot.length < 3 || data.plot.length > 64 || !data.plot.every(p => coordinate(p, site))) return null;
    if (!record(data.road) || !coordinate(data.road.a, site) || !coordinate(data.road.b, site) || !within(data.road.widthM, 4, 40)) return null;
    if (!record(data.program) || !['condominium', 'office'].includes(String(data.program.use))) return null;
    if (!within(data.program.floorHeightM, 2.8, 4.5) || !within(data.program.targetFloors, 1, 30) || !Number.isInteger(data.program.targetFloors) || !within(data.program.coverageRatio, 0.2, 0.8)) return null;
    if (!within(data.sideSetbackM, 1, 10)) return null;
    return {
      ...base, id: typeof data.id === 'string' ? data.id.slice(0, 100) : 'saved-study',
      plot: data.plot as LonLat[],
      road: { ...base.road, a: data.road.a, b: data.road.b, widthM: data.road.widthM, evidence: 'assumed', name: typeof data.road.name === 'string' ? data.road.name.slice(0, 120) : 'Study road' },
      program: data.program as unknown as Program,
      rules: { ...base.rules, sideSetbackM: data.sideSetbackM },
    };
  } catch { return null; }
}

export function restoreStudy(base: Scenario, site: SiteContext): { scenario: Scenario; message: string } {
  try {
    const raw = localStorage.getItem(storageKey(site.id)) ?? localStorage.getItem(STORAGE_KEY);
    const saved = parseSavedStudy(raw, base, site);
    return { scenario: saved ?? base, message: saved ? 'Restored on this device' : raw ? 'Saved inputs could not be restored; loaded the example.' : 'Example study' };
  } catch { return { scenario: base, message: 'Local storage unavailable' }; }
}

export function saveStudy(scenario: Scenario): boolean {
  try {
    localStorage.setItem(storageKey(scenario.siteId), JSON.stringify({
      schemaVersion: 1, siteId: scenario.siteId, id: scenario.id,
      plot: scenario.plot, road: scenario.road, program: scenario.program, sideSetbackM: scenario.rules.sideSetbackM,
    }));
    return true;
  } catch { return false; }
}
