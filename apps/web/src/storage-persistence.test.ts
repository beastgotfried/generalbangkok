// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuleProfile, SiteContext } from '@sitelens/domain';
import { initialScenario, restoreStudy, saveStudy } from './storage';

const site: SiteContext = {
  id: 'test-site', name: 'Test site', district: 'Test', origin: [100.54, 13.78], bbox: [100.53, 13.77, 100.55, 13.79], buildings: [], roads: [], landUse: [], sources: [], attribution: 'Test fixture', dataTimestamp: '2026-01-01',
  presets: [{ id: 'study', name: 'Study boundary', ring: [[100.54, 13.78], [100.541, 13.78], [100.54, 13.781]], road: { a: [100.54, 13.779], b: [100.541, 13.779], widthM: 12, evidence: 'assumed', name: 'Test road' }, provenance: { sourceId: 'test', method: 'synthetic', evidence: 'assumed', note: 'Test geometry' } }],
};
const rules: RuleProfile = {
  id: 'test-rules', version: '1', zoneCode: 'test', title: 'Test only', status: 'reference', farMax: 4, osrMinPercent: 10, sideSetbackM: 3, absoluteHeightM: null, roadHeightSlope: 2,
  minimumOpenSpaceRatio: { condominium: 0.3, office: 0.1 }, highRise: { thresholdM: 23, minimumRoadWidthM: 10, setbackM: 6 }, sources: [], scopeNotes: ['Test fixture'],
};
const base = initialScenario(site, rules);

describe('saved study round trip', () => {
  beforeEach(() => localStorage.clear());

  it('saves and restores the concept a reader selected', () => {
    const savedAt = saveStudy({ ...base, program: { ...base.program, targetFloors: 9 } }, 1);
    expect(savedAt).toBeGreaterThan(0);
    const restored = restoreStudy(base, site);
    expect(restored.message).toBe('Restored on this device');
    expect(restored.scenario.program.targetFloors).toBe(9);
    expect(restored.schemeIndex).toBe(1);
    expect(restored.savedAt).toBe(savedAt);
  });

  it('round-trips an index past the current concept count for the workspace to clamp', () => {
    saveStudy(base, 99);
    const restored = restoreStudy(base, site);
    // Storage must not silently decide what the fallback is; the workspace
    // clamps against the concept count it actually evaluates.
    expect(restored.schemeIndex).toBe(99);
  });

  it('restores an old payload without a concept index on the first concept', () => {
    localStorage.setItem(`sitelens.study.v1:${site.id}`, JSON.stringify({
      schemaVersion: 1, siteId: site.id, id: base.id, plot: base.plot, road: base.road, program: base.program, sideSetbackM: base.rules.sideSetbackM,
    }));
    const restored = restoreStudy(base, site);
    expect(restored.scenario.program.use).toBe('condominium');
    expect(restored.schemeIndex).toBe(0);
    expect(restored.savedAt).toBe(0);
    expect(restored.message).toBe('Restored on this device');
  });

  it('reports local storage failure without losing the example study', () => {
    const fail = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    try {
      expect(saveStudy(base, 0)).toBeNull();
      const restored = restoreStudy(base, site);
      // getItem is intact but the key was never written; the example still loads.
      expect(restored.scenario.program.use).toBe(base.program.use);
    } finally {
      fail.mockRestore();
    }
  });
});
