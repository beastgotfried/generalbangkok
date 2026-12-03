import { describe, expect, it } from 'vitest';
import { referenceRules, siteContext } from '@sitelens/data';
import type { Program, Scenario } from '@sitelens/domain';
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

/**
 * The app's real study scenario: the Silom context snapshot with the Y.9
 * reference profile. The figures in the review report come from this input,
 * so the regression tests bind to it.
 */
const silomScenario = (program: Partial<Program> = {}): Scenario => {
  const preset = siteContext.presets[0];
  if (!preset) throw new Error('No study preset in the context snapshot.');
  return {
    schemaVersion: 1,
    id: 'silom-study',
    siteId: siteContext.id,
    origin: siteContext.origin,
    plot: preset.ring,
    plotEvidence: 'assumed',
    zoneEvidence: 'unknown',
    road: preset.road,
    program: {
      use: 'condominium',
      floorHeightM: 3.2,
      targetFloors: 7,
      coverageRatio: 0.6,
      ...program,
    },
    rules: { ...referenceRules },
  };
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
    // A stated quantity carries no limit: a limit makes the row render as a
    // comparison and dresses a statement up as a test the model never ran.
    expect(finding?.limit).toBeNull();
  });

  it('states the road height plane rather than testing it', () => {
    expect(findingById('height-plane')?.relation).toBe('informational');
  });

  it('states the coupled gross floor area budget rather than testing it', () => {
    // budgetMaxGfa clamps the coupled budget to farMax x plot area, so
    // "coupled <= FAR budget" is true for every input and the two numbers
    // coincide whenever FAR binds; the Silom study showed 18,901.3 <= 18,901.3.
    const finding = findingById('max-gfa', {
      program: { targetFloors: 30 },
      rules: { farMax: 8 },
    });
    expect(finding?.relation).toBe('informational');
    expect(finding?.limit).toBeNull();
    // The two budgets being conflated must both be named in the explanation.
    expect(finding?.explanation).toMatch(/FAR allowance/i);
    expect(finding?.explanation).toMatch(/coupled budget/i);
  });

  it('states the ground coverage cap rather than testing it', () => {
    // The candidate search erodes the footprint until the program cap holds,
    // so the rendered ratio and the cap are the same number on screen:
    // 0.6x <= 0.6x. A check that cannot fail must not read as a pass.
    const finding = findingById('coverage');
    expect(finding?.relation).toBe('informational');
    expect(finding?.limit).toBeNull();
    // Both quantities stay visible in words: the rendered coverage and the cap.
    expect(finding?.explanation).toMatch(/coverage cap/i);
    expect(finding?.explanation).toMatch(/rendered/i);
  });

  it('states the high-rise road-side setback rather than testing it', () => {
    // The road-band front setback never exceeds width/2 + highRise setback,
    // so the max of the two equals the limit for every input: 12 >= 12 on the
    // fixture, 11.3 >= 11.3 on the Silom study.
    const finding = findingById('high-rise-road-edge-setback', {
      program: { targetFloors: 12, floorHeightM: 3 },
      rules: { sideSetbackM: 1 },
    });
    expect(finding?.relation).toBe('informational');
    expect(finding?.limit).toBeNull();
    expect(finding?.explanation).toMatch(/larger of/i);
  });

  it('states the permeability requirement rather than comparing open space with half of itself', () => {
    // limit = 0.5 x measured, so "measured >= limit" is true for every input.
    const finding = findingById('permeability-coverage', { plotLocal: rectangle(90, 70) });
    expect(finding?.relation).toBe('informational');
    expect(finding?.limit).toBeNull();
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
    for (const finding of informational) {
      expect(finding.limit, `${finding.id} limit`).toBeNull();
    }
  });
});

describe('the envelope ledger and the GFA ledger each state what they sum', () => {
  it('shows the 3,402 m² envelope-to-scheme gap as the program cut, not an error', () => {
    const assessment = evaluateScenario(silomScenario());
    const envelope = assessment.findings.find(finding => finding.id === 'envelope-gfa');
    const broad = assessment.schemes.find(scheme => scheme.metrics.floors <= 7);
    expect(broad).toBeDefined();
    const ledger = broad!.findings.find(finding => finding.id === 'gfa-ledger');
    expect(envelope).toBeDefined();
    expect(ledger).toBeDefined();
    // The envelope row states a sum; it cannot carry a limit.
    expect(envelope?.relation).toBe('informational');
    expect(envelope?.limit).toBeNull();
    // It says what it sums: the setback region cut only by the 2:1 plane,
    // before any program budget.
    expect(envelope?.explanation).toMatch(/2:1 road-height plane/i);
    expect(envelope?.explanation).toMatch(/coverage, FAR, and OSR/i);
    // The scheme row names the envelope it sits inside and the program budget
    // that makes it smaller, so the two ledgers differ by design, not error.
    expect(ledger?.explanation).toMatch(/envelope/i);
    expect(ledger?.explanation).toMatch(/coverage/i);
    // Both rows carry their own exact totals, and they reconcile:
    // 14,742.7 - 11,340.7 = 3,402.0.
    const envelopeSum = assessment.envelope.reduce((sum, plate) => sum + plate.areaM2, 0);
    expect(envelope?.explanation).toContain(envelopeSum.toFixed(1));
    expect(ledger?.explanation).toContain(broad!.metrics.grossFloorAreaM2.toFixed(1));
    expect(envelopeSum - broad!.metrics.grossFloorAreaM2).toBeCloseTo(3402.0, 1);
  });
});

describe('every figure says which design it came from', () => {
  it('does not present an envelope maximum as the observed floor area', () => {
    // An investor persona found one property carrying four floor areas:
    // 11,341 on the card and 35,082.4 under "Observed GFA" with nothing to
    // reconcile them.
    const assessment = evaluateScenario(makeScenario({
      program: { targetFloors: 30, floorHeightM: 3.2 },
    }));
    const shown = Math.max(...assessment.schemes.map(s => s.metrics.grossFloorAreaM2));
    for (const id of ['extra-large-coverage', 'extra-large-road-coverage']) {
      const finding = assessment.findings.find(f => f.id === id);
      if (!finding) continue;
      expect(finding.explanation, id).not.toMatch(/observed gfa/i);
      // If it quotes a figure above the shown design, it must say so.
      if ((finding.measured ?? 0) > shown + 1) {
        expect(finding.explanation, id).toMatch(/height envelope/i);
        expect(finding.explanation, id).toContain(shown.toFixed(1));
      }
    }
  });

  it('says which candidate the open-space figure belongs to', () => {
    const assessment = evaluateScenario(makeScenario());
    const finding = assessment.findings.find(f => f.id === 'permeability-coverage');
    expect(finding?.explanation).toMatch(/among the candidates shown/i);
  });
});

describe('an evidence row states evidence, it is not an applied value', () => {
  /*
   * The zoning row printed "Unconfirmed" as its measurement and APPLIED as
   * its badge on the same line: the panel called an unverified zone applied.
   * The row carries no measured value, so no consumer may present it as a
   * value the model applied, however strong the published-plan read is.
   */
  it('reports zoning evidence with no measured value beside the plan resolution', () => {
    const assessment = evaluateScenario(silomScenario());
    const evidence = assessment.findings.find(finding => finding.id === 'zone-evidence');
    expect(evidence).toBeDefined();
    expect(evidence!.relation).toBe('informational');
    expect(evidence!.measured).toBeNull();
    expect(evidence!.limit).toBeNull();
    // The evidence flag stays an input, and the row says so in words.
    expect(evidence!.explanation).toContain('The scenario zone flag remains "unknown"');
    // The published plan read is its own row, which may pass on its own terms.
    const resolution = assessment.findings.find(finding => finding.id === 'zone-plan-resolution');
    expect(resolution?.status).toBe('pass');
  });

  it('reports unverified zoning evidence as unknown, never as a pass', () => {
    const assessment = evaluateScenario(makeScenario({ zoneEvidence: 'unknown' }));
    const evidence = assessment.findings.find(finding => finding.id === 'zone-evidence');
    expect(evidence?.status).toBe('unknown');
    expect(evidence?.measured).toBeNull();
  });
});
