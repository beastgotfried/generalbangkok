import { evaluateScenario } from '@sitelens/engine';
import type { AnalysisRequest, AnalysisResponse } from '@sitelens/domain';

self.onmessage = (event: MessageEvent<AnalysisRequest>) => {
  const { requestId, scenario } = event.data;
  let response: AnalysisResponse;
  try {
    response = { requestId, ok: true, assessment: evaluateScenario(scenario) };
  } catch (error) {
    response = { requestId, ok: false, error: error instanceof Error ? error.message : 'The study could not be evaluated.' };
  }
  self.postMessage(response);
};
