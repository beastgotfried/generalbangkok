import { Component, lazy, Suspense, type ReactNode } from 'react';
import type { SceneViewProps } from './SceneView';

const SceneView = lazy(() => import('./SceneView').then(module => ({ default: module.SceneView })));

class SceneBoundary extends Component<{ children: ReactNode; onPlan: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="scene-fallback" role="status">
      <strong>3D could not be loaded.</strong>
      <p>Your study and assessment are still available in Plan.</p>
      <button className="small-button primary" onClick={this.props.onPlan}>Use plan view</button>
      <button className="text-button" onClick={() => window.location.reload()}>Reload workspace</button>
    </div>;
  }
}

/** Outside the lazy import: chunk-download failures are caught here too. */
export function ScenePanel(props: SceneViewProps) {
  return <SceneBoundary onPlan={props.onPlan}>
    <Suspense fallback={<div className="scene-fallback">Loading the 3D workspace…</div>}>
      <SceneView {...props} />
    </Suspense>
  </SceneBoundary>;
}
