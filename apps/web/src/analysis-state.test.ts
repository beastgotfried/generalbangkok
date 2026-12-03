import { describe, expect, it } from 'vitest';
import type { Assessment } from '@sitelens/domain';
import { analysisReducer, initialAnalysis } from './analysis-state';

const assessment: Assessment = {
  schemaVersion: 1, engineVersion: 'test', inputFingerprint: 'test', plot: { outer: [], holes: [] }, buildable: [], envelope: [], plotAreaM2: 0, maxGfaM2: 0,
  schemes: [], findings: [], warnings: [], verdict: 'infeasible',
};
describe('background response ordering', () => {
  it('a stale success cannot overwrite newer inputs', () => {
    const first = analysisReducer(initialAnalysis, { type: 'request', requestId: 1 });
    const second = analysisReducer(first, { type: 'request', requestId: 2 });
    const stale = analysisReducer(second, { type: 'response', response: { requestId: 1, ok: true, assessment } });
    expect(stale).toBe(second);
    expect(stale.assessment).toBeNull();
    const current = analysisReducer(stale, { type: 'response', response: { requestId: 2, ok: true, assessment } });
    expect(current.status).toBe('ready');
    expect(current.assessment).toBe(assessment);
  });
  it('a stale failure does not hide a successful current assessment', () => {
    const requested = analysisReducer(initialAnalysis, { type: 'request', requestId: 3 });
    const success = analysisReducer(requested, { type: 'response', response: { requestId: 3, ok: true, assessment } });
    expect(analysisReducer(success, { type: 'response', response: { requestId: 2, ok: false, error: 'Old request failed' } })).toBe(success);
  });
  it('new input keeps the settled result on screen but marks it stale', () => {
    // The building used to vanish on every slider step. The last settled
    // assessment stays for display only, and the stale flag is what stops a
    // report pairing new inputs with an old result.
    const previous = { requestId: 1, status: 'ready' as const, assessment, error: null, stale: false };
    const next = analysisReducer(previous, { type: 'request', requestId: 2 });
    expect(next.assessment).toBe(assessment);
    expect(next.stale).toBe(true);
    expect(next.status).toBe('pending');
    const settled = analysisReducer(next, { type: 'response', response: { requestId: 2, ok: true, assessment } });
    expect(settled.stale).toBe(false);
    expect(settled.status).toBe('ready');
  });

  it('a failed current request does not keep presenting the old result', () => {
    const previous = { requestId: 1, status: 'ready' as const, assessment, error: null, stale: false };
    const pending = analysisReducer(previous, { type: 'request', requestId: 2 });
    const failed = analysisReducer(pending, { type: 'response', response: { requestId: 2, ok: false, error: 'Plot projection failed' } });
    expect(failed.assessment).toBeNull();
    expect(failed.status).toBe('error');
    expect(failed.stale).toBe(false);
  });
});
