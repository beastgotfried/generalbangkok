import { useEffect, useReducer, useRef, useState } from 'react';
import type { AnalysisResponse, Scenario } from '@sitelens/domain';
import { analysisReducer, initialAnalysis } from './analysis-state';

/**
 * How long a request may stay unanswered before the worker is presumed dead.
 *
 * A Web Worker that has thrown inside its module, or a browser that killed the
 * thread to reclaim memory, leaves `postMessage` with no error and no reply, so
 * the status pill sat on "Recalculating" forever. The engine evaluates this
 * study in well under a second, so this is a liveness guard, not a budget.
 */
const WORKER_TIMEOUT_MS = 12_000;

export function useAnalysis(scenario: Scenario) {
  const worker = useRef<Worker | null>(null);
  const sequence = useRef(0);
  const requestedScenario = useRef<Scenario | null>(null);
  const answered = useRef(0);
  /** One respawn only: a worker that dies twice is a fault to report, not to hide. */
  const respawned = useRef(false);
  const [generation, setGeneration] = useState(0);
  const [state, dispatch] = useReducer(analysisReducer, initialAnalysis);
  useEffect(() => {
    let instance: Worker | null = null;
    try {
      instance = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' });
      worker.current = instance;
      instance.onmessage = (event: MessageEvent<AnalysisResponse>) => {
        answered.current = Math.max(answered.current, event.data.requestId);
        dispatch({ type: 'response', response: event.data });
      };
      instance.onerror = () => {
        dispatch({
          type: 'response',
          response: { requestId: sequence.current, ok: false, error: 'The analysis worker stopped. Reload this page to start it again.' },
        });
        if (respawned.current) return;
        respawned.current = true;
        setGeneration(value => value + 1);
      };
      return () => {
        instance?.terminate();
        if (worker.current === instance) worker.current = null;
      };
    } catch {
      worker.current = null;
      return;
    }
  }, [generation]);
  useEffect(() => {
    const requestId = ++sequence.current;
    requestedScenario.current = scenario;
    dispatch({ type: 'request', requestId });
    const post = window.setTimeout(() => {
      if (worker.current) worker.current.postMessage({ requestId, scenario });
      else dispatch({ type: 'response', response: { requestId, ok: false, error: 'This browser could not start background analysis. Enable Web Workers and reload.' } });
    }, 90);
    // A worker that never answers is a stopped worker. Say so once, and give
    // the study one fresh worker so a transient kill does not end the session.
    const watchdog = window.setTimeout(() => {
      if (answered.current >= requestId || sequence.current !== requestId) return;
      dispatch({
        type: 'response',
        response: {
          requestId,
          ok: false,
          error: 'The analysis worker stopped responding. Reload this page if the study does not settle after this retry.',
        },
      });
      if (respawned.current) return;
      respawned.current = true;
      setGeneration(value => value + 1);
    }, WORKER_TIMEOUT_MS);
    return () => {
      window.clearTimeout(post);
      window.clearTimeout(watchdog);
    };
  }, [scenario, generation]);
  /*
   * The render before the request effect runs still holds the old state. It is
   * reported as pending, but the settled assessment stays on screen marked
   * stale, so the massing does not blink between two slider values.
   */
  if (requestedScenario.current !== scenario) {
    return {
      ...state,
      status: 'pending' as const,
      stale: state.assessment !== null,
      error: null,
    };
  }
  return state;
}
