import type { AnalysisResponse, Assessment } from '@sitelens/domain';

export interface AnalysisState {
  requestId: number;
  status: 'pending' | 'ready' | 'error';
  assessment: Assessment | null;
  error: string | null;
  /**
   * True when the assessment on screen was computed from earlier inputs.
   *
   * The massing, the envelope, and the concept cards used to disappear on
   * every slider step, so the reader watched their building vanish and come
   * back while dragging. Keeping the last settled assessment on screen and
   * marking it stale is the honest middle: the scene does not flicker, and
   * nothing that consumes a result (the export, the verdict) may treat a
   * stale assessment as the answer to the current inputs.
   */
  stale: boolean;
}
export const initialAnalysis: AnalysisState = {
  requestId: 0,
  status: 'pending',
  assessment: null,
  error: null,
  stale: false,
};
export function analysisReducer(
  state: AnalysisState,
  action: { type: 'request'; requestId: number } | { type: 'response'; response: AnalysisResponse },
): AnalysisState {
  if (action.type === 'request') {
    return {
      requestId: action.requestId,
      status: 'pending',
      // Retain the settled result for display only; `stale` gates every use
      // that could be mistaken for the answer to the new inputs.
      assessment: state.assessment,
      stale: state.assessment !== null,
      error: null,
    };
  }
  if (action.response.requestId !== state.requestId) return state;
  return action.response.ok
    ? { ...state, status: 'ready', assessment: action.response.assessment, error: null, stale: false }
    : { ...state, status: 'error', assessment: null, error: action.response.error, stale: false };
}
