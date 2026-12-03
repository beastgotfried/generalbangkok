import { useEffect, useReducer, useRef } from 'react';
import type { AnalysisResponse, Scenario } from '@sitelens/domain';
import { analysisReducer, initialAnalysis } from './analysis-state';

export function useAnalysis(scenario: Scenario) {
  const worker = useRef<Worker | null>(null);
  const sequence = useRef(0);
  const requestedScenario = useRef<Scenario | null>(null);
  const [state, dispatch] = useReducer(analysisReducer, initialAnalysis);
  useEffect(() => {
    try {
      const instance = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' });
      worker.current = instance;
      instance.onmessage = (event: MessageEvent<AnalysisResponse>) => dispatch({ type: 'response', response: event.data });
      instance.onerror = () => dispatch({ type: 'response', response: { requestId: sequence.current, ok: false, error: 'The analysis worker stopped. Reload this page to start it again.' } });
      return () => { instance.terminate(); worker.current = null; };
    } catch {
      worker.current = null;
    }
  }, []);
  useEffect(() => {
    const requestId = ++sequence.current;
    requestedScenario.current = scenario;
    dispatch({ type: 'request', requestId });
    const timer = window.setTimeout(() => {
      if (worker.current) worker.current.postMessage({ requestId, scenario });
      else dispatch({ type: 'response', response: { requestId, ok: false, error: 'This browser could not start background analysis. Enable Web Workers and reload.' } });
    }, 90);
    return () => window.clearTimeout(timer);
  }, [scenario]);
  // Hide the old assessment during the render before the request effect runs.
  // Otherwise an immediate export could pair new inputs with an old result.
  return requestedScenario.current === scenario ? state : { ...state, status: 'pending' as const, assessment: null, error: null };
}
