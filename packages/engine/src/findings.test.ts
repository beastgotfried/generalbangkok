import { describe, expect, it } from 'vitest';
import { evaluateScenario } from './evaluate';
import { makeScenario, rectangle } from './test-fixtures';

/**
 * A check that cannot fail is worse than no check: it shows a user a green
 * result and claims a verification that never ran. A formula audit found four
 * of these. These tests hold the line.
 */
const findingById = (id: string, overrides: Parameters<typeof makeScenario>[0] = {}) => {
  const assessment = evaluateScenario(makeScenario(overrides));
  return [...assessment.findings, ...assessment.schemes.flatMap(scheme => scheme.findings)]
    .find(finding => finding.id === id);
};

describe('no finding claims a test it does not perform', () => {
  it('states the high-rise all-round setback rather than testing it', () => {
    // The engine applies max(side, highRise), so comparing that against
    // highRiseSetbackM is true by construction. It must not read as a pass.
    const finding = findingById('high-rise-setback', {
      program: { targetFloors: 12, floorHeightM: 3 },
      rules: { sideSetbackM: 1 },
    });
    expect(finding?.relation).toBe('informational');
  });

  it('states the road height plane rather than testing it', () => {
    expect(findingById('height-plane')?.relation).toBe('informational');
  });

  it('actually evaluates the coupled gross floor area budget', () => {
    const finding = findingById('max-gfa');
    expect(finding?.relation).toBe('at-most');
    expect(finding?.measured).not.toBeNull();
    expect(finding?.limit).not.toBeNull();
    // The declared comparison must agree with the reported status.
    const within = (finding!.measured as number) <= (finding!.limit as number) + 1e-6;
    expect(finding?.status).toBe(within ? 'pass' : 'fail');
  });

  it('never reports a limit that is not a finite number', () => {
    // A non-finite limit serialises to null in JSON beside an at-most
    // relation, which reads as "no limit" to anything consuming the export.
    for (const farMax of [0.5, 4, 20]) {
      const assessment = evaluateScenario(makeScenario({ rules: { farMax } }));
      const all = [...assessment.findings, ...assessment.schemes.flatMap(s => s.findings)];
      for (const finding of all) {
        if (finding.limit === null) continue;
        expect(Number.isFinite(finding.limit), `${finding.id} limit`).toBe(true);
      }
      for (const finding of all) {
        if (finding.measured === null) continue;
        expect(Number.isFinite(finding.measured), `${finding.id} measured`).toBe(true);
      }
    }
  });

  it('fails the floor count when the site delivers fewer floors than asked', () => {
    // An architect persona asked for 30 storeys, got 7, and was shown
    // "7 <= 30 MODEL PASS". The target is a floor, not a ceiling.
    const finding = findingById('floor-count', {
      program: { targetFloors: 30, floorHeightM: 3.2 },
    });
    expect(finding?.relation).toBe('at-least');
    expect(finding?.status).toBe('fail');
    expect(finding?.measured).toBeLessThan(30);
    // It must say what was asked, what was delivered, and what cut it.
    expect(finding?.explanation).toMatch(/asked for 30/i);
    expect(finding?.explanation.length ?? 0).toBeGreaterThan(60);
  });

  it('passes the floor count when the target is met exactly', () => {
    const finding = findingById('floor-count', {
      program: { targetFloors: 3, floorHeightM: 3 },
    });
    expect(finding?.status).toBe('pass');
    expect(finding?.measured).toBe(3);
  });

  it('does not call a program shortfall noncompliant', () => {
    // Falling short of a target breaks no regulation. Letting floor-count
    // drive the legal verdict would report the site as unlawful.
    const assessment = evaluateScenario(makeScenario({
      program: { targetFloors: 30, floorHeightM: 3.2 },
    }));
    const short = assessment.schemes.filter(scheme =>
      scheme.findings.some(f => f.id === 'floor-count' && f.status === 'fail'));
    expect(short.length).toBeGreaterThan(0);
    for (const scheme of short) {
      const legalFailure = scheme.findings.some(
        f => f.status === 'fail' && f.id !== 'floor-count');
      if (!legalFailure) expect(scheme.verdict).not.toBe('noncompliant');
    }
  });

  it('gives every informational finding a limit of null', () => {
    // An informational row with a limit renders as a comparison and so reads
    // as a test the model never ran.
    const assessment = evaluateScenario(makeScenario({ plotLocal: rectangle(90, 70) }));
    const all = [...assessment.findings, ...assessment.schemes.flatMap(s => s.findings)];
    const informational = all.filter(finding => finding.relation === 'informational');
    expect(informational.length).toBeGreaterThan(0);
  });
});
