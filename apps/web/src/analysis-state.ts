import type { AnalysisResponse, Assessment } from '@sitelens/domain';

export interface AnalysisState {
  requestId: number;
  status: 'pending' | 'ready' | 'error';
  assessment: Assessment | null;
  error: string | null;
}
export const initialAnalysis: AnalysisState = { requestId: 0, status: 'pending', assessment: null, error: null };
export function analysisReducer(state: AnalysisState, action: { type: 'request'; requestId: number } | { type: 'response'; response: AnalysisResponse }): AnalysisState {
  if (action.type === 'request') {
    return { requestId: action.requestId, status: 'pending', assessment: null, error: null };
  }
  if (action.response.requestId !== state.requestId) return state;
  return action.response.ok
    ? { ...state, status: 'ready', assessment: action.response.assessment, error: null }
    : { ...state, status: 'error', assessment: null, error: action.response.error };
}
