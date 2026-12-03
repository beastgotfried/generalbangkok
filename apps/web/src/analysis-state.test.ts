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
  it('new input clears the prior result so a report cannot combine different scenarios', () => {
    const previous = { requestId: 1, status: 'ready' as const, assessment, error: null };
    const next = analysisReducer(previous, { type: 'request', requestId: 2 });
    expect(next.assessment).toBeNull();
    expect(next.status).toBe('pending');
  });
});
