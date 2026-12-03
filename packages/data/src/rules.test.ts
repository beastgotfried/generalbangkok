import { describe, expect, it } from 'vitest';
import {
  officialZoneAreas,
  referenceRules,
  y9ReferenceProfile,
  zoningFixtureMetadata,
} from './rules';

describe('reference rule citations', () => {
  it('cites a provision, a publication, a date and a retrieval route for every source', () => {
    expect(y9ReferenceProfile.sources.length).toBeGreaterThan(0);
    for (const source of y9ReferenceProfile.sources) {
      expect(source.clause, `${source.id} needs a clause`).toBeTruthy();
      expect(source.publication, `${source.id} needs a publication`).toBeTruthy();
      expect(source.publishedAt, `${source.id} needs a publication date`).toMatch(
        /^\d{4}-\d{2}-\d{2}$/,
      );
      expect(source.retrieval, `${source.id} needs a retrieval route`).toBeTruthy();
    }
  });

  /**
   * Nothing in the transcribed Y.9 profile was read from a clean official text
   * layer. The BMA ordinance came from a mirror after the official URL
   * returned 403, and the 2026 amendment needed OCR. Upgrading a record to
   * 'official-text' has to be a deliberate, verified change rather than an
   * accident.
   */
  it('does not claim an official text layer the Y.9 transcript has not read', () => {
    for (const source of y9ReferenceProfile.sources) {
      expect(source.retrieval, `${source.id} retrieval route`).not.toBe('official-text');
    }
  });

  it('keeps every source id unique so a finding cannot cite ambiguously', () => {
    const ids = y9ReferenceProfile.sources.map(source => source.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('records the open-space basis conflict rather than asserting a winner', () => {
    const note = y9ReferenceProfile.sources.find(source => source.id === 'mr55')?.note ?? '';
    expect(note).toContain('Both instruments are in force');
    expect(y9ReferenceProfile.scopeNotes.join(' ')).toContain('does not resolve which governs');
  });

  it('records that published plan data resolved the disputed zone rather than deleting the dispute', () => {
    const notes = y9ReferenceProfile.scopeNotes.join(' ');
    expect(notes).toContain('ZONE FAMILY DISPUTED');
    expect(notes).toContain('ZONE FAMILY RESOLVED BY PUBLISHED PLAN DATA');
    expect(notes).toContain('พ.5-6');
  });
});

describe('official published plan zone profile', () => {
  it('builds the product profile from the cached official plan fixture', () => {
    expect(referenceRules.id).toBe('bkk-plan-2013-zones');
    expect(referenceRules.status).toBe('verified');
    expect(referenceRules.zoneDetermination?.method).toBe('official-plan');
    const serviceSource = referenceRules.sources.find(source => source.id === 'bma-plan-2556-zone-service');
    expect(serviceSource).toBeDefined();
    expect(serviceSource?.retrieval).toBe('official-text');
    expect(serviceSource?.clause).toContain('แผนผัง');
  });

  it('carries the published plan polygons with the numbers the service returns', () => {
    expect(officialZoneAreas.length).toBe(3);
    const codes = officialZoneAreas.map(zone => zone.zoneCode).sort();
    expect(codes).toEqual(['พ.5-5', 'พ.5-6', 'ส.-49']);
    for (const zone of officialZoneAreas) {
      expect(zone.rings.length).toBeGreaterThan(0);
      expect(zone.maxHeightM).toBeNull();
      expect(zone.minLotSqW).toBeNull();
    }
    const commercial = officialZoneAreas.find(zone => zone.zoneCode === 'พ.5-6');
    expect(commercial?.farMax).toBe(10);
    expect(commercial?.osrMinPercent).toBe(3);
    expect(commercial?.impliedMaxCoveragePct).toBeCloseTo(70, 9);
    const utility = officialZoneAreas.find(zone => zone.zoneCode === 'ส.-49');
    expect(utility?.farMax).toBe(0);
    expect(utility?.impliedMaxCoveragePct).toBeNull();
  });

  it('declares a labelled Y.9 fallback for plots that resolve to no cached zone', () => {
    const fallback = referenceRules.zoneDetermination?.fallback;
    expect(fallback?.zoneCode).toBe('Y.9');
    expect(fallback?.farMax).toBe(7);
    expect(fallback?.osrMinPercent).toBe(4.5);
  });

  it('records the fixture source, retrieval route and cross-check agreement', () => {
    expect(zoningFixtureMetadata.source.endpoint).toContain('bangkok.go.th');
    expect(zoningFixtureMetadata.source.layerIndex).toBe(0);
    expect(zoningFixtureMetadata.integrity.coveragePercent).toBeGreaterThan(99.99);
    expect(zoningFixtureMetadata.crossCheck.agreementForStudyZone).toBe('consistent');
    expect(zoningFixtureMetadata.crossCheck.studyZoneCodes).toContain('พ.5-6');
  });

  it('never embeds a live service call: the profile carries polygons, not an endpoint to query', () => {
    const text = JSON.stringify(referenceRules);
    expect(text).not.toMatch(/fetch\(|XMLHttpRequest|import\(/);
  });
});
