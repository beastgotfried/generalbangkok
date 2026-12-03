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

export type ParsedStudy = { scenario: Scenario; schemeIndex: number; savedAt: number };

/** Restore only bounded editor inputs. A stored object cannot promote evidence or replace law. */
export function parseSavedStudy(raw: string | null, base: Scenario, site: SiteContext): ParsedStudy | null {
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
      scenario: {
        ...base, id: typeof data.id === 'string' ? data.id.slice(0, 100) : 'saved-study',
        plot: data.plot as LonLat[],
        road: { ...base.road, a: data.road.a, b: data.road.b, widthM: data.road.widthM, evidence: 'assumed', name: typeof data.road.name === 'string' ? data.road.name.slice(0, 120) : 'Study road' },
        program: data.program as unknown as Program,
        rules: { ...base.rules, sideSetbackM: data.sideSetbackM },
      },
      // Payloads saved before this fix carry neither field. A missing index
      // means the reader had left the first concept selected, and a missing
      // write time just means cross-tab comparison can only start at the
      // next save; treating either as broken would discard a usable study.
      // An index past the end of the concept list is not corrupt either: a
      // shorter list can legitimately result from the restored inputs, so
      // the workspace clamps it and writes the fallback back.
      schemeIndex: typeof data.schemeIndex === 'number' && Number.isInteger(data.schemeIndex) && data.schemeIndex >= 0 ? data.schemeIndex : 0,
      savedAt: typeof data.savedAt === 'number' && Number.isFinite(data.savedAt) && data.savedAt >= 0 ? data.savedAt : 0,
    };
  } catch { return null; }
}

export function restoreStudy(base: Scenario, site: SiteContext): { scenario: Scenario; schemeIndex: number; savedAt: number; message: string } {
  try {
    const raw = localStorage.getItem(storageKey(site.id)) ?? localStorage.getItem(STORAGE_KEY);
    const parsed = parseSavedStudy(raw, base, site);
    return {
      scenario: parsed?.scenario ?? base,
      schemeIndex: parsed?.schemeIndex ?? 0,
      savedAt: parsed?.savedAt ?? 0,
      message: parsed ? 'Restored on this device' : raw ? 'Saved inputs could not be restored; loaded the example.' : 'Example study',
    };
  } catch { return { scenario: base, schemeIndex: 0, savedAt: 0, message: 'Local storage unavailable' }; }
}

export function saveStudy(scenario: Scenario, schemeIndex: number): number | null {
  try {
    // The write time is the single ordering signal other tabs can trust
    // without sharing memory: it says which side saved last.
    const savedAt = Date.now();
    localStorage.setItem(storageKey(scenario.siteId), JSON.stringify({
      schemaVersion: 1, siteId: scenario.siteId, id: scenario.id,
      plot: scenario.plot, road: scenario.road, program: scenario.program, sideSetbackM: scenario.rules.sideSetbackM,
      schemeIndex: Number.isInteger(schemeIndex) && schemeIndex >= 0 ? schemeIndex : 0,
      savedAt,
    }));
    return savedAt;
  } catch { return null; }
}

/** Every key a stored study can live under, newest first. */
export function studyStorageKeys(siteId: string): string[] {
  return [storageKey(siteId), STORAGE_KEY];
}

/** The write time of a stored study, or null when the raw value is not a usable payload. */
export function storedSavedAt(raw: string | null, siteId: string): number | null {
  if (!raw) return null;
  try {
    const data: unknown = JSON.parse(raw);
    if (!record(data) || data.schemaVersion !== 1 || data.siteId !== siteId) return null;
    return typeof data.savedAt === 'number' && Number.isFinite(data.savedAt) && data.savedAt >= 0 ? data.savedAt : null;
  } catch { return null; }
}
