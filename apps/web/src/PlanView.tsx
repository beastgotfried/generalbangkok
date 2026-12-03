import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { ArrowUUpLeftIcon, CheckIcon, MinusIcon, PlusIcon, XIcon } from '@phosphor-icons/react';
import { project, unproject } from '@sitelens/engine';
import type { Assessment, LonLat, Point2, RoadInput, Scenario, Scheme, SiteContext } from '@sitelens/domain';
import { placePlot } from './place-plot';

const pathFor = (points: Point2[]) => points.map((p, index) => `${index ? 'L' : 'M'} ${p.x} ${-p.y}`).join(' ') + ' Z';

/** Metres per scale-bar segment, longest first; the widest that fits is used. */
const SCALE_STEPS_M = [100, 50, 20, 10, 5];
/** Mouse wheels report lines, trackpads report pixels; one line is this many pixels. */
const WHEEL_PX_PER_LINE = 30;
/** The most vertices a drawn boundary may carry. */
const MAX_VERTICES = 64;

export function PlanView({ context, scenario, assessment, scheme, drawing, placing, onFinishDrawing, onFinishPlacing, onPlotChange, onPlace }: {
  context: SiteContext; scenario: Scenario; assessment: Assessment | null; scheme?: Scheme;
  drawing: boolean; placing: boolean;
  onFinishDrawing: () => void; onFinishPlacing: () => void;
  onPlotChange: (ring: LonLat[]) => void; onPlace: (ring: LonLat[], road: RoadInput) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef<number | null>(null);
  const moved = useRef(false);
  const [draft, setDraft] = useState<Point2[]>([]);
  /*
   * The refusal reason for the last placement attempt, shown in the placing
   * toolbar. It clears when the mode closes, so the next visit starts with
   * the hint, not a stale complaint about an earlier spot.
   */
  const [placeMessage, setPlaceMessage] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  /*
   * Panning the plan. The centre is deliberately fixed so a vertex drag does
   * not move the viewport under the hand, so the pan is a separate offset.
   * It rides the wheel channel, which a trackpad drives with two fingers and
   * a mouse with its wheel: the pointer channel is already spoken for by
   * vertex dragging and by click-to-add while drawing, so putting pan there
   * would have collided with both.
   */
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const plot = useMemo(() => scenario.plot.map(p => project(p, scenario.origin)), [scenario.plot, scenario.origin]);
  // Keep the viewport fixed while a vertex moves; resetting the preset remounts this view.
  const [center] = useState(() => ({ x: plot.reduce((sum, p) => sum + p.x, 0) / plot.length, y: plot.reduce((sum, p) => sum + p.y, 0) / plot.length }));
  const roads = useMemo(() => context.roads.map(road => ({ ...road, points: road.line.map(p => project(p, scenario.origin)) })), [context, scenario.origin]);
  const buildings = useMemo(() => context.buildings.map(building => ({ id: building.id, rings: building.rings.map(ring => ring.map(p => project(p, scenario.origin))) })), [context, scenario.origin]);
  const toPoint = (event: PointerEvent<SVGSVGElement> | React.MouseEvent<SVGSVGElement>) => {
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return null;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: -point.y };
  };
  const inContext = (point: Point2) => {
    const p = unproject(point, scenario.origin);
    return p[0] >= context.bbox[0] && p[0] <= context.bbox[2] && p[1] >= context.bbox[1] && p[1] <= context.bbox[3];
  };
  const finish = () => {
    if (draft.length < 3) return;
    onPlotChange(draft.map(p => unproject(p, scenario.origin)));
    setDraft([]); onFinishDrawing();
  };
  const road = [project(scenario.road.a, scenario.origin), project(scenario.road.b, scenario.origin)];
  useEffect(() => {
    setPlaceMessage(null);
  }, [placing]);
  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      // Pinch-zoom arrives as ctrl+wheel; leave it to the zoom buttons.
      if (event.ctrlKey) return;
      event.preventDefault();
      const perPixel = event.deltaMode === 1 ? WHEEL_PX_PER_LINE : 1;
      const metresPerPixel = (350 / zoom) / (element.clientWidth || 1);
      setPan(current => ({
        x: current.x + event.deltaX * perPixel * metresPerPixel,
        y: current.y + event.deltaY * perPixel * metresPerPixel,
      }));
    };
    // React's synthetic wheel is passive, so preventDefault would be ignored
    // and the page would scroll while the plan panned.
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [zoom]);
  /*
   * Distinct plate outlines only. A 30-storey scheme stacks 30 plates, and
   * drawing every one of them in plan lays identical rings on top of each
   * other: the duplicates add nothing a reader can see and thicken the stroke
   * until the setbacks stop reading.
   */
  const plates = useMemo(() => {
    const seen = new Set<string>();
    return (scheme?.floors ?? []).filter(plate => {
      const key = plate.polygons
        .map(polygon => polygon.outer.map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(';'))
        .join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [scheme]);
  /*
   * A plan without a scale is a picture, not a drawing. The viewBox is in
   * metres, so the bar is sized in the same units the reader is measuring.
   */
  const scaleM = SCALE_STEPS_M.find(step => step <= 170 / zoom) ?? SCALE_STEPS_M[SCALE_STEPS_M.length - 1]!;
  return <div className={`plan-view ${drawing ? 'is-drawing' : ''} ${placing ? 'is-placing' : ''}`}>
    <svg ref={svg} role="img" tabIndex={0} data-plates={plates.length} aria-label={drawing ? 'Draw a study boundary: click to add points, Enter to finish, Backspace to undo, Escape to cancel.' : placing ? 'Place a starting plot: click the plan where the study should sit, or Escape to cancel. Drag a numbered boundary vertex to reshape at any time.' : 'Site plan. Drag a numbered boundary vertex, or use the coordinate editor below the study settings.'}
      viewBox={`${center.x + pan.x - 175 / zoom} ${-center.y + pan.y - 145 / zoom} ${350 / zoom} ${290 / zoom}`}
      onPointerMove={event => {
        if (dragging.current === null) return;
        const point = toPoint(event);
        if (!point || !inContext(point)) return;
        moved.current = true;
        const next = [...scenario.plot]; next[dragging.current] = unproject(point, scenario.origin); onPlotChange(next);
      }}
      onPointerUp={event => { dragging.current = null; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
      onPointerCancel={() => { dragging.current = null; }}
      onClick={event => {
        if (moved.current) { moved.current = false; return; }
        if (placing) {
          /*
           * A tap on a vertex handle is the start of a drag, never a
           * placement: the handle carries its own pointer channel and the
           * plan must not replace the study under the hand that is about to
           * reshape it. The moved guard above already covers real drags.
           */
          if (!(event.target instanceof Element) || event.target.closest('.plot-handle')) return;
          const point = toPoint(event);
          if (!point) return;
          if (!inContext(point)) { setPlaceMessage('The clicked point is outside the mapped coverage. Nothing was placed.'); return; }
          const result = placePlot({
            at: unproject(point, scenario.origin),
            context,
            previousRoad: scenario.road,
          });
          if (result.ok) {
            /* The mode ends on success; the placed plot then behaves exactly
             * like a drawn or example boundary, and the next deliberate click
             * can only arrive after re-entering the mode. */
            onPlace(result.ring, result.road);
            onFinishPlacing();
          } else {
            setPlaceMessage(result.reason);
          }
          return;
        }
        if (!drawing || draft.length >= MAX_VERTICES) return;
        const point = toPoint(event); if (point && inContext(point)) setDraft(previous => [...previous, point]);
      }}
      onKeyDown={event => {
        if (placing) {
          if (event.key === 'Escape') { event.preventDefault(); onFinishPlacing(); }
          return;
        }
        if (!drawing) return;
        if (event.key === 'Enter') { event.preventDefault(); finish(); }
        if (event.key === 'Backspace') { event.preventDefault(); setDraft(points => points.slice(0, -1)); }
        if (event.key === 'Escape') { setDraft([]); onFinishDrawing(); }
      }}>
      {roads.map(item => <polyline key={item.id} points={item.points.map(p => `${p.x},${-p.y}`).join(' ')} fill="none" stroke="#34464d" strokeWidth={item.widthM} strokeLinecap="round" strokeLinejoin="round" />)}
      {buildings.map(building => <path key={building.id} d={building.rings.map(pathFor).join(' ')} fill="#43535a" stroke="#627178" strokeWidth={0.3} fillRule="evenodd" />)}
      <path d={pathFor(plot)} fill="#b9dda3" fillOpacity={0.16} stroke="#d6efc1" strokeWidth={0.8} />
      {assessment?.buildable.map((polygon, index) => <path key={index} d={[polygon.outer, ...polygon.holes].map(pathFor).join(' ')} fill="#b9dda3" fillOpacity={0.23} stroke="#b4d79a" strokeWidth={0.5} strokeDasharray="2 2" fillRule="evenodd" />)}
      {/*
        The proposal itself. Without it the plan drew the plot, a setback ring
        and the neighbours, so a slender tower and a broad slab produced the
        same drawing: the pane called the authoritative editor showed nothing
        of what was being decided. The ground plate is filled because it is
        what meets the site; the plates above are outlined so a setback or a
        step reads as a line of its own rather than thickening the fill.
      */}
      {!drawing && plates.map((plate, index) => <path
        key={plate.level}
        d={plate.polygons.map(polygon => [polygon.outer, ...polygon.holes].map(pathFor).join(' ')).join(' ')}
        fill={index === 0 ? '#cdeeb0' : 'none'}
        fillOpacity={index === 0 ? 0.5 : 0}
        stroke="#7fa468"
        strokeWidth={index === 0 ? 0.7 : 0.35}
        fillRule="evenodd"
      />)}
      <polyline points={road.map(p => `${p.x},${-p.y}`).join(' ')} fill="none" stroke="#e8b779" strokeWidth={1.3} strokeDasharray="3 2" />
      {!drawing && plot.map((point, index) => <g key={index} onPointerDown={event => {
        event.stopPropagation(); dragging.current = index; moved.current = false; svg.current?.setPointerCapture(event.pointerId);
      }} className="plot-handle">
        <circle cx={point.x} cy={-point.y} r={3.5 / zoom} fill="#d5efbc" stroke="#101b1e" strokeWidth={0.75} />
        <text x={point.x} y={-point.y + 1.2 / zoom} textAnchor="middle" fill="#13201b" fontSize={3.7 / zoom} pointerEvents="none">{index + 1}</text>
      </g>)}
      {drawing && <>
        <polyline points={draft.map(p => `${p.x},${-p.y}`).join(' ')} fill={draft.length > 2 ? '#c8e8ad' : 'none'} fillOpacity={0.18} stroke="#d6efc1" strokeWidth={0.9} />
        {draft.map((p, i) => <circle key={i} cx={p.x} cy={-p.y} r={1.5 / zoom} fill="#d6efc1" />)}
      </>}
      {/*
        Scale bar, bottom left, in the viewBox's own metres. Line weights are
        divided by zoom so the annotation keeps one apparent thickness while
        the drawing scales under it.
      */}
      <g className="plan-scale" pointerEvents="none" transform={`translate(${center.x + 158 / zoom - scaleM} ${-center.y + 86 / zoom})`}>
        <line x1={0} y1={0} x2={scaleM} y2={0} stroke="#cfdcd6" strokeWidth={0.9 / zoom} />
        <line x1={0} y1={-2.5 / zoom} x2={0} y2={2.5 / zoom} stroke="#cfdcd6" strokeWidth={0.9 / zoom} />
        <line x1={scaleM} y1={-2.5 / zoom} x2={scaleM} y2={2.5 / zoom} stroke="#cfdcd6" strokeWidth={0.9 / zoom} />
        <text x={scaleM / 2} y={-5 / zoom} textAnchor="middle" fill="#cfdcd6" fontSize={7 / zoom}>{scaleM} m</text>
      </g>
    </svg>
    <div className="plan-zoom"><button className="icon-button" aria-label="Zoom in on plan" onClick={() => setZoom(value => Math.min(3, value * 1.25))}><PlusIcon /></button><button className="icon-button" aria-label="Zoom out on plan" onClick={() => setZoom(value => Math.max(0.5, value / 1.25))}><MinusIcon /></button></div>
    {drawing && <div className="drawing-toolbar" role="status">
      <span>{draft.length} {draft.length === 1 ? 'vertex' : 'vertices'} · {draft.length >= MAX_VERTICES ? `limit of ${MAX_VERTICES} reached` : 'click to add'}</span>
      <button className="icon-button" aria-label="Undo last vertex" disabled={!draft.length} onClick={() => setDraft(points => points.slice(0, -1))}><ArrowUUpLeftIcon /></button>
      <button className="small-button primary" disabled={draft.length < 3} onClick={finish}><CheckIcon /> Finish</button>
      <button className="icon-button" aria-label="Cancel drawing" onClick={() => { setDraft([]); onFinishDrawing(); }}><XIcon /></button>
    </div>}
    {placing && <div className="drawing-toolbar placing-toolbar" role="status">
      {placeMessage
        ? <span className="placing-warning">{placeMessage}</span>
        : <span>Click the plan where the study should sit.</span>}
      <button className="icon-button" aria-label="Cancel placing" onClick={() => { setPlaceMessage(null); onFinishPlacing(); }}><XIcon /></button>
    </div>}
  </div>;
}
