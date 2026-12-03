import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { ArrowUUpLeftIcon, CheckIcon, MinusIcon, PlusIcon, XIcon } from '@phosphor-icons/react';
import { project, unproject } from '@sitelens/engine';
import type { Assessment, LonLat, Point2, RoadInput, Scenario, Scheme, SiteContext } from '@sitelens/domain';
import { placePlot } from './place-plot';

const pathFor = (points: Point2[]) => points.map((p, index) => `${index ? 'L' : 'M'} ${p.x} ${-p.y}`).join(' ') + ' Z';

/*
 * The same land-use palette the minimap uses. The plan and the minimap show
 * the same city, so a reader who learns the colours in one must not have to
 * learn them again in the other.
 */
const LAND_USE_COLOR: Record<string, string> = {
  residential: '#6b8fb5',
  commercial: '#c9975a',
  retail: '#c57060',
  industrial: '#9080a8',
  civic: '#75a396',
  green: '#6f9463',
  other: '#5d6a73',
};

/** Below this a label is noise: the shape is too small to carry its name. */
const MIN_LABEL_AREA_M2 = 900;
/** Roads thinner than this are service lanes; naming them all buries Silom. */
const MIN_LABELLED_ROAD_WIDTH_M = 8;

const ringArea = (ring: readonly Point2[]): number => {
  let twice = 0;
  for (let index = 0; index < ring.length; index += 1) {
    const a = ring[index]!;
    const b = ring[(index + 1) % ring.length]!;
    twice += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twice) / 2;
};

const ringCentroid = (ring: readonly Point2[]): Point2 => ({
  x: ring.reduce((sum, p) => sum + p.x, 0) / ring.length,
  y: ring.reduce((sum, p) => sum + p.y, 0) / ring.length,
});

/** The longest straight run of a polyline, which is where a name fits. */
function longestSegment(points: readonly Point2[]): { a: Point2; b: Point2; length: number } | null {
  let best: { a: Point2; b: Point2; length: number } | null = null;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]!;
    const b = points[index]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!best || length > best.length) best = { a, b, length };
  }
  return best;
}

/** Metres per scale-bar segment, longest first; the widest that fits is used. */
const SCALE_STEPS_M = [100, 50, 20, 10, 5];
/** Mouse wheels report lines, trackpads report pixels; one line is this many pixels. */
const WHEEL_PX_PER_LINE = 30;
/** The most vertices a drawn boundary may carry. */
const MAX_VERTICES = 64;

export function PlanView({ context, scenario, assessment, scheme, drawing, placing, focus, onFinishDrawing, onFinishPlacing, onPlotChange, onPlace }: {
  context: SiteContext; scenario: Scenario; assessment: Assessment | null; scheme?: Scheme;
  drawing: boolean; placing: boolean;
  /** Somewhere the reader picked off the area map, or null to frame the study. */
  focus?: { at: LonLat; name: string | null } | null;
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
  const [center, setCenter] = useState(() => ({ x: plot.reduce((sum, p) => sum + p.x, 0) / plot.length, y: plot.reduce((sum, p) => sum + p.y, 0) / plot.length }));
  /*
   * A teleport moves the viewport, which is the one case where the centre must
   * move on its own. The pan offset goes back to zero with it: leaving an old
   * offset in place lands the reader beside the region they picked rather than
   * on it. Each pick is a fresh object, so picking the same region twice still
   * recentres after the reader has panned away.
   */
  useEffect(() => {
    if (!focus) return;
    setCenter(project(focus.at, scenario.origin));
    setPan({ x: 0, y: 0 });
  }, [focus, scenario.origin]);
  const roads = useMemo(() => context.roads.map(road => ({ ...road, points: road.line.map(p => project(p, scenario.origin)) })), [context, scenario.origin]);
  const buildings = useMemo(() => context.buildings.map(building => ({ id: building.id, rings: building.rings.map(ring => ring.map(p => project(p, scenario.origin))) })), [context, scenario.origin]);
  /*
   * Land-use regions, drawn under everything else. Without them the plan was
   * grey shapes on a dark field: true, and unreadable as a place. The colours
   * are the minimap's, so the two views teach the same legend once.
   */
  const landUse = useMemo(() => (context.landUse ?? []).map(area => ({
    id: area.id,
    klass: area.class,
    name: area.name,
    rings: area.rings.map(ring => ring.map(p => project(p, scenario.origin))),
  })), [context, scenario.origin]);
  /*
   * Labels are filtered, not exhaustive. Every one of the 556 mapped roads
   * carries a name and 250 buildings do; printing them all turns the drawing
   * into a word cloud. Only roads wide enough to matter and shapes large
   * enough to hold their own name are labelled.
   */
  const roadLabels = useMemo(() => roads
    .filter(road => road.widthM >= MIN_LABELLED_ROAD_WIDTH_M && road.name)
    .map(road => {
      const segment = longestSegment(road.points);
      if (!segment || segment.length < 40) return null;
      const angle = Math.atan2(-(segment.b.y - segment.a.y), segment.b.x - segment.a.x) * 180 / Math.PI;
      return {
        id: road.id,
        name: road.name,
        x: (segment.a.x + segment.b.x) / 2,
        y: -(segment.a.y + segment.b.y) / 2,
        // Keep text upright: a name mirrored end-for-end is unreadable.
        angle: angle > 90 || angle < -90 ? angle + 180 : angle,
        length: segment.length,
      };
    })
    .filter((label): label is NonNullable<typeof label> => label !== null)
    /*
     * One label per road name, and it must be the run nearest the study. A
     * road arrives from OSM as many ways, so Naradhiwas Rajanagarindra Road
     * printed three times down one street and read as a rendering fault.
     * Keeping the longest run instead deduplicated correctly and then put Si
     * Lom Road's label off-screen, which loses the name that matters most
     * here: the one the study faces.
     */
    .sort((left, right) =>
      Math.hypot(left.x - center.x, left.y + center.y)
      - Math.hypot(right.x - center.x, right.y + center.y))
    .filter((label, index, all) => all.findIndex(other => other.name === label.name) === index),
    [roads, center]);
  const buildingLabels = useMemo(() => buildings
    .map(building => {
      const outer = building.rings[0];
      const name = context.buildings.find(item => item.id === building.id)?.name;
      if (!outer || !name || ringArea(outer) < MIN_LABEL_AREA_M2) return null;
      const centre = ringCentroid(outer);
      return { id: building.id, name, x: centre.x, y: -centre.y };
    })
    .filter((label): label is NonNullable<typeof label> => label !== null), [buildings, context]);
  const regionLabels = useMemo(() => landUse
    .map(area => {
      const outer = area.rings[0];
      if (!outer || !area.name || ringArea(outer) < MIN_LABEL_AREA_M2 * 4) return null;
      const centre = ringCentroid(outer);
      return { id: area.id, name: area.name, klass: area.klass, x: centre.x, y: -centre.y };
    })
    .filter((label): label is NonNullable<typeof label> => label !== null), [landUse]);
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
      {landUse.map(area => <path
        key={area.id}
        d={area.rings.map(pathFor).join(' ')}
        fill={LAND_USE_COLOR[area.klass] ?? LAND_USE_COLOR.other}
        fillOpacity={0.3}
        stroke={LAND_USE_COLOR[area.klass] ?? LAND_USE_COLOR.other}
        strokeOpacity={0.45}
        strokeWidth={0.4}
        fillRule="evenodd"
      />)}
      {roads.map(item => <polyline key={item.id} points={item.points.map(p => `${p.x},${-p.y}`).join(' ')} fill="none" stroke="#34464d" strokeWidth={item.widthM} strokeLinecap="round" strokeLinejoin="round" />)}
      {buildings.map(building => <path key={building.id} d={building.rings.map(pathFor).join(' ')} fill="#43535a" stroke="#627178" strokeWidth={0.3} fillRule="evenodd" />)}
      {/*
        Names sit above the city and below the study, so the proposal always
        reads on top of its context. Font sizes divide by zoom so a label
        keeps one apparent size while the drawing scales under it.
      */}
      <g className="plan-labels" pointerEvents="none">
        {regionLabels.map(label => <text
          key={label.id} x={label.x} y={label.y} textAnchor="middle"
          fill={LAND_USE_COLOR[label.klass] ?? LAND_USE_COLOR.other}
          fillOpacity={0.95} fontSize={4.6 / zoom} fontWeight={600}
        >{label.name}</text>)}
        {buildingLabels.map(label => <text
          key={label.id} x={label.x} y={label.y} textAnchor="middle"
          fill="#9fb0b6" fontSize={3.4 / zoom}
        >{label.name}</text>)}
        {roadLabels.map(label => <text
          key={label.id} x={label.x} y={label.y} textAnchor="middle"
          transform={`rotate(${label.angle} ${label.x} ${label.y})`}
          fill="#c3d2d6" fontSize={3.8 / zoom} letterSpacing={0.4 / zoom}
        >{label.name}</text>)}
      </g>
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
        : <span>{focus
          /* Naming the arrival confirms the teleport landed where it was
           * aimed. Unmapped land has no name, and saying so is more honest
           * than inventing one for the land most of Silom is made of. */
          ? `Moved to ${focus.name ?? 'unmapped land'}. Click the plan where the study should sit.`
          : 'Click the plan where the study should sit.'}</span>}
      <button className="icon-button" aria-label="Cancel placing" onClick={() => { setPlaceMessage(null); onFinishPlacing(); }}><XIcon /></button>
    </div>}
  </div>;
}
