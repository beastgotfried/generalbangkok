import { describe, expect, it } from 'vitest';
import type { RuleProfile, SiteContext } from '@sitelens/domain';
import { initialScenario, parseSavedStudy, storedSavedAt, studyStorageKeys } from './storage';

const site: SiteContext = {
  id: 'test-site', name: 'Test site', district: 'Test', origin: [100.54, 13.78], bbox: [100.53, 13.77, 100.55, 13.79], buildings: [], roads: [], landUse: [], sources: [], attribution: 'Test fixture', dataTimestamp: '2026-01-01',
  presets: [{ id: 'study', name: 'Study boundary', ring: [[100.54, 13.78], [100.541, 13.78], [100.54, 13.781]], road: { a: [100.54, 13.779], b: [100.541, 13.779], widthM: 12, evidence: 'assumed', name: 'Test road' }, provenance: { sourceId: 'test', method: 'synthetic', evidence: 'assumed', note: 'Test geometry' } }],
};
const rules: RuleProfile = {
  id: 'test-rules', version: '1', zoneCode: 'test', title: 'Test only', status: 'reference', farMax: 4, osrMinPercent: 10, sideSetbackM: 3, absoluteHeightM: null, roadHeightSlope: 2,
  minimumOpenSpaceRatio: { condominium: 0.3, office: 0.1 }, highRise: { thresholdM: 23, minimumRoadWidthM: 10, setbackM: 6 }, sources: [], scopeNotes: ['Test fixture'],
};
const base = initialScenario(site, rules);
const serialized = () => ({ ...base, sideSetbackM: 3 });

describe('saved study boundary', () => {
  it('restores valid editor values while retaining the current reference rules', () => {
    const saved = { ...serialized(), program: { ...base.program, targetFloors: 8 }, rules: { ...rules, farMax: 100, status: 'verified' }, zoneEvidence: 'verified', plotEvidence: 'verified' };
    const restored = parseSavedStudy(JSON.stringify(saved), base, site)!.scenario;
    expect(restored.program.targetFloors).toBe(8);
    expect(restored.rules.farMax).toBe(4);
    expect(restored.rules.status).toBe('reference');
    expect(restored.zoneEvidence).toBe('unknown');
    expect(restored.plotEvidence).toBe('assumed');
    expect(restored.road.evidence).toBe('assumed');
  });
  it.each(['{', 'null', '[]', '{}', JSON.stringify({ ...serialized(), schemaVersion: 2 }), JSON.stringify({ ...serialized(), siteId: 'other-site' })])('rejects malformed or incompatible storage: %s', raw => {
    expect(parseSavedStudy(raw, base, site)).toBeNull();
  });
  it('rejects out-of-region vertices, excessive vertex counts and unsupported program input', () => {
    expect(parseSavedStudy(JSON.stringify({ ...serialized(), plot: [[0, 0], ...base.plot] }), base, site)).toBeNull();
    expect(parseSavedStudy(JSON.stringify({ ...serialized(), plot: Array.from({ length: 65 }, () => base.plot[0]) }), base, site)).toBeNull();
    expect(parseSavedStudy(JSON.stringify({ ...serialized(), program: { ...base.program, targetFloors: 4.5 } }), base, site)).toBeNull();
    expect(parseSavedStudy(JSON.stringify({ ...serialized(), road: { ...base.road, widthM: -1 } }), base, site)).toBeNull();
  });
  it('restores the concept a reader had selected with its write time', () => {
    const restored = parseSavedStudy(JSON.stringify({ ...serialized(), schemeIndex: 1, savedAt: 1234 }), base, site)!;
    expect(restored.schemeIndex).toBe(1);
    expect(restored.savedAt).toBe(1234);
  });
  it('keeps payloads without a usable concept index on the first concept', () => {
    expect(parseSavedStudy(JSON.stringify(serialized()), base, site)!.schemeIndex).toBe(0);
    expect(parseSavedStudy(JSON.stringify({ ...serialized(), schemeIndex: -2 }), base, site)!.schemeIndex).toBe(0);
    expect(parseSavedStudy(JSON.stringify({ ...serialized(), schemeIndex: 1.5 }), base, site)!.schemeIndex).toBe(0);
    expect(parseSavedStudy(JSON.stringify({ ...serialized(), schemeIndex: '1' }), base, site)!.schemeIndex).toBe(0);
  });
  it('reads the write time only from a usable study payload', () => {
    expect(storedSavedAt(null, site.id)).toBeNull();
    expect(storedSavedAt('{', site.id)).toBeNull();
    expect(storedSavedAt(JSON.stringify(serialized()), site.id)).toBeNull();
    expect(storedSavedAt(JSON.stringify({ ...serialized(), savedAt: 999 }), 'other-site')).toBeNull();
    expect(storedSavedAt(JSON.stringify({ ...serialized(), savedAt: 999 }), site.id)).toBe(999);
  });
  it('names both keys a stored study can live under', () => {
    expect(studyStorageKeys(site.id)).toEqual([`sitelens.study.v1:${site.id}`, 'sitelens.study.v1']);
  });
});
