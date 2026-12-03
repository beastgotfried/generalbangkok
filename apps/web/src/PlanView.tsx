import { memo, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { ArrowUUpLeftIcon, CheckIcon, XIcon } from '@phosphor-icons/react';
import { boundsOverlap, intersectPolygons, polygonsArea, project, ringArea, ringBounds, ringCentroid, stripCollinearVertices, unproject } from '@sitelens/engine';
import type { Assessment, Bounds2, LandUseClass, LonLat, Point2, RoadInput, Scenario, Scheme, SiteContext } from '@sitelens/domain';
import { placePlot } from './place-plot';
import { plural } from './format';
import { LAND_USE_COLOR } from './land-use-style';
import { classifyFootprint, floorPlateOutlineKey, polygonsOverlap } from './scene-geometry';
import { WHEEL_PX_PER_LINE } from './spatial-index';

const pathFor = (points: Point2[]) => points.map((p, index) => `${index ? 'L' : 'M'} ${p.x} ${-p.y}`).join(' ') + ' Z';

/** Below this a label is noise: the shape is too small to carry its name. */
const MIN_LABEL_AREA_M2 = 900;
/** Roads thinner than this are service lanes; naming them all buries Silom. */
const MIN_LABELLED_ROAD_WIDTH_M = 8;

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
/** The most vertices a drawn boundary may carry. */
const MAX_VERTICES = 64;
/** Pointer travel before a background press commits to panning, pixels. */
const PAN_SLOP_PX = 5;
/** Minimum distance between consecutive drawn vertices, metres. */
const MIN_VERTEX_SPACING_M = 0.5;
export const PLAN_MIN_ZOOM = 0.5;
export const PLAN_MAX_ZOOM = 6;

interface ProjectedLandUse {
  id: string;
  klass: LandUseClass;
  name?: string;
  rings: Point2[][];
}
interface ProjectedRoad {
  id: string;
  name: string;
  widthM: number;
  points: Point2[];
}
interface ProjectedBuilding {
  id: string;
  name?: string;
  rings: Point2[][];
  bounds: Bounds2 | null;
}

/**
 * Memoized static city layers so panning or vertex dragging never reconciles
 * 2,380+ SVG context elements on every pointer event.
 */
const PlanContextLayers = memo(function PlanContextLayers({
  landUse,
  roads,
  plainBuildings,
  replacedBuildings,
  conflictingBuildings,
  regionLabels,
  buildingLabels,
  roadLabels,
  zoom,
}: {
  landUse: readonly ProjectedLandUse[];
  roads: readonly ProjectedRoad[];
  plainBuildings: readonly ProjectedBuilding[];
  replacedBuildings: readonly ProjectedBuilding[];
  conflictingBuildings: readonly ProjectedBuilding[];
  regionLabels: readonly { id: string; name: string; klass: LandUseClass; x: number; y: number }[];
  buildingLabels: readonly { id: string; name: string; x: number; y: number }[];
  roadLabels: readonly { id: string; name: string; x: number; y: number; angle: number }[];
  zoom: number;
}) {
  return <>
    {landUse.map(area => <path
      key={area.id}
      d={area.rings.map(pathFor).join(' ')}
      fill={LAND_USE_COLOR[area.klass] ?? LAND_USE_COLOR.other}
      fillOpacity={0.3}
      stroke={LAND_USE_COLOR[area.klass] ?? LAND_USE_COLOR.other}
      strokeOpacity={0.45}
      strokeWidth={0.4 / zoom}
      fillRule="evenodd"
    />)}
    {roads.map(item => <polyline key={item.id} points={item.points.map(p => `${p.x},${-p.y}`).join(' ')} fill="none" stroke="#34464d" strokeWidth={item.widthM} strokeLinecap="round" strokeLinejoin="round" />)}
    {plainBuildings.map(building => <path key={building.id} d={building.rings.map(pathFor).join(' ')} fill="#43535a" stroke="#627178" strokeWidth={0.3 / zoom} fillRule="evenodd" />)}
    {conflictingBuildings.map(building => <path
      key={building.id}
      data-treatment="conflicting"
      d={building.rings.map(pathFor).join(' ')}
      fill="#8a7a63"
      fillOpacity={0.55}
      stroke="#d4b88c"
      strokeWidth={0.55 / zoom}
      strokeDasharray={`${2.4 / zoom} ${1.6 / zoom}`}
      fillRule="evenodd"
    />)}
    {replacedBuildings.map(building => <path
      key={building.id}
      data-treatment="replaced"
      d={building.rings.map(pathFor).join(' ')}
      fill="none"
      stroke="#9a8f7a"
      strokeOpacity={0.8}
      strokeWidth={0.45 / zoom}
      strokeDasharray={`${1.8 / zoom} ${1.4 / zoom}`}
      fillRule="evenodd"
    />)}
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
  </>;
});

export function PlanView({
  context, scenario, assessment, scheme, drawing, placing, focus, zoom, onZoomChange,
  onFinishDrawing, onFinishPlacing, onPlotChange, onPlace,
}: {
  context: SiteContext; scenario: Scenario; assessment: Assessment | null; scheme?: Scheme;
  drawing: boolean; placing: boolean;
  /** Somewhere the reader picked off the area map, or null to frame the study. */
  focus?: { at: LonLat; name: string | null } | null;
  zoom: number;
  onZoomChange: (next: number | ((current: number) => number)) => void;
  onFinishDrawing: () => void; onFinishPlacing: () => void;
  onPlotChange: (ring: LonLat[]) => void; onPlace: (ring: LonLat[], road: RoadInput) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef<{ index: number; pointerId: number } | null>(null);
  const panning = useRef<{ pointerId: number; clientX: number; clientY: number; startPan: Point2; active: boolean } | null>(null);
  const moved = useRef(false);
  const [draft, setDraft] = useState<Point2[]>([]);
  const [cursor, setCursor] = useState<Point2 | null>(null);
  const [drawMessage, setDrawMessage] = useState<string | null>(null);
  const [placeMessage, setPlaceMessage] = useState<string | null>(null);
  /*
   * Separate pan offset keeps the study centre fixed while dragging a vertex.
   * Both two-finger wheel slides and pointer drag-pan update this offset using
   * the SVG screen CTM so pan tracks the pointer 1:1 at every aspect ratio.
   */
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const plot = useMemo(() => scenario.plot.map(p => project(p, scenario.origin)), [scenario.plot, scenario.origin]);
  const [center, setCenter] = useState(() => ringCentroid(plot));
  useEffect(() => {
    if (!focus) return;
    setCenter(project(focus.at, scenario.origin));
    setPan({ x: 0, y: 0 });
  }, [focus, scenario.origin]);

  const roads = useMemo<ProjectedRoad[]>(
    () => context.roads.map(road => ({ id: road.id, name: road.name, widthM: road.widthM, points: road.line.map(p => project(p, scenario.origin)) })),
    [context, scenario.origin],
  );
  const buildings = useMemo<ProjectedBuilding[]>(
    () => context.buildings.map(building => {
      const rings = building.rings.map(ring => ring.map(p => project(p, scenario.origin)));
      const outer = rings[0];
      return { id: building.id, name: building.name, rings, bounds: outer ? ringBounds(outer) : null };
    }),
    [context, scenario.origin],
  );
  const { plainBuildings, replacedBuildings, conflictingBuildings } = useMemo(() => {
    const plain: ProjectedBuilding[] = [];
    const replaced: ProjectedBuilding[] = [];
    const conflicting: ProjectedBuilding[] = [];
    const plotBounds = ringBounds(plot);
    for (const building of buildings) {
      const outer = building.rings[0];
      if (!outer || outer.length < 3 || !plotBounds || !building.bounds || !boundsOverlap(building.bounds, plotBounds)) {
        plain.push(building);
        continue;
      }
      const treatment = classifyFootprint(
        { outer, holes: building.rings.slice(1) },
        plot,
        polygonsOverlap,
        rings => polygonsArea(rings as never),
        (fpOuter, plotRing) => Math.abs(polygonsArea(
          intersectPolygons([{ outer: fpOuter as Point2[], holes: [] }], [{ outer: plotRing as Point2[], holes: [] }]),
        )),
      );
      if (treatment === 'replaced') replaced.push(building);
      else if (treatment === 'conflicting') conflicting.push(building);
      else plain.push(building);
    }
    return { plainBuildings: plain, replacedBuildings: replaced, conflictingBuildings: conflicting };
  }, [buildings, plot]);
  const landUse = useMemo<ProjectedLandUse[]>(
    () => (context.landUse ?? []).map(area => ({
      id: area.id,
      klass: area.class,
      name: area.name,
      rings: area.rings.map(ring => ring.map(p => project(p, scenario.origin))),
    })),
    [context, scenario.origin],
  );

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
        angle: angle > 90 || angle < -90 ? angle + 180 : angle,
      };
    })
    .filter((label): label is NonNullable<typeof label> => label !== null)
    .sort((left, right) =>
      Math.hypot(left.x - center.x, left.y + center.y)
      - Math.hypot(right.x - center.x, right.y + center.y))
    .filter((label, index, all) => all.findIndex(other => other.name === label.name) === index),
    [roads, center]);
  const buildingLabels = useMemo(() => buildings
    .map(building => {
      const outer = building.rings[0];
      if (!outer || !building.name || ringArea(outer) < MIN_LABEL_AREA_M2) return null;
      const centre = ringCentroid(outer);
      return { id: building.id, name: building.name, x: centre.x, y: -centre.y };
    })
    .filter((label): label is NonNullable<typeof label> => label !== null), [buildings]);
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
  const screenMetresPerPx = () => {
    const matrix = svg.current?.getScreenCTM();
    if (matrix && matrix.a > 0 && matrix.d > 0) {
      return { x: 1 / matrix.a, y: 1 / matrix.d };
    }
    const fallback = (350 / zoom) / (svg.current?.clientWidth || 1);
    return { x: fallback, y: fallback };
  };
  const inContext = (point: Point2) => {
    const p = unproject(point, scenario.origin);
    return p[0] >= context.bbox[0] && p[0] <= context.bbox[2] && p[1] >= context.bbox[1] && p[1] <= context.bbox[3];
  };
  const clampToContext = (point: Point2): LonLat => {
    const [lon, lat] = unproject(point, scenario.origin);
    return [
      Math.max(context.bbox[0], Math.min(context.bbox[2], lon)),
      Math.max(context.bbox[1], Math.min(context.bbox[3], lat)),
    ];
  };
  const finish = () => {
    if (draft.length < 3) return;
    /*
     * A hand-drawn boundary is not a wireframe. A reader who clicks five
     * points for a rectangle puts one on an edge, and that redundant vertex
     * made an obviously correct boundary fail the collinearity check. The
     * stripped ring encloses the same land: only points on the line between
     * their neighbours are removed, inside the validator's own tolerance.
     */
    const ring = stripCollinearVertices(draft);
    if (ring.length < 3) {
      setDrawMessage('These points form a line, not a boundary. Add a point off the line.');
      return;
    }
    onPlotChange(ring.map(p => unproject(p, scenario.origin)));
    setDraft([]);
    setCursor(null);
    setDrawMessage(null);
    onFinishDrawing();
  };
  const road = [project(scenario.road.a, scenario.origin), project(scenario.road.b, scenario.origin)];

  useEffect(() => {
    setPlaceMessage(null);
  }, [placing]);
  useEffect(() => {
    if (!drawing) {
      setCursor(null);
      setDrawMessage(null);
    }
  }, [drawing]);

  // Focus the plan ONLY when entering draw/place mode so vertex clicks never
  // steal focus back from toolbar buttons or sidebars.
  useEffect(() => {
    if (drawing || placing) svg.current?.focus({ preventScroll: true });
  }, [drawing, placing]);

  // Single window keyboard handler using refs so Backspace/Enter/Escape fire
  // once regardless of which element holds focus.
  const keyStateRef = useRef({ draft, drawing, placing, finish, onFinishDrawing, onFinishPlacing });
  keyStateRef.current = { draft, drawing, placing, finish, onFinishDrawing, onFinishPlacing };
  useEffect(() => {
    if (!drawing && !placing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName))) return;
      const state = keyStateRef.current;
      if (state.placing) {
        if (event.key === 'Escape') { event.preventDefault(); state.onFinishPlacing(); }
        return;
      }
      if (!state.drawing) return;
      if (event.key === 'Enter') { event.preventDefault(); state.finish(); }
      if (event.key === 'Backspace') { event.preventDefault(); setDraft(points => points.slice(0, -1)); setDrawMessage(null); }
      if (event.key === 'Escape') { event.preventDefault(); setDraft([]); setCursor(null); setDrawMessage(null); state.onFinishDrawing(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawing, placing]);

  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.ctrlKey) {
        // Trackpad pinch or Ctrl+wheel zooms smoothly in plan view.
        const factor = Math.exp(-event.deltaY * 0.008);
        onZoomChange(current => Math.max(PLAN_MIN_ZOOM, Math.min(PLAN_MAX_ZOOM, current * factor)));
        return;
      }
      const perPixel = event.deltaMode === 1 ? WHEEL_PX_PER_LINE : 1;
      const scale = screenMetresPerPx();
      setPan(current => ({
        x: current.x + event.deltaX * perPixel * scale.x,
        y: current.y + event.deltaY * perPixel * scale.y,
      }));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [zoom, onZoomChange]);

  const plates = useMemo(() => {
    const seen = new Set<string>();
    return (scheme?.floors ?? []).filter(plate => {
      const key = floorPlateOutlineKey(plate);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [scheme]);

  const scaleM = SCALE_STEPS_M.find(step => step <= 170 / zoom) ?? SCALE_STEPS_M[SCALE_STEPS_M.length - 1]!;
  const closeThresholdM = 8 / zoom;
  const nearFirstVertex = drawing && draft.length >= 3 && cursor !== null
    && Math.hypot(cursor.x - draft[0]!.x, cursor.y - draft[0]!.y) <= closeThresholdM;

  return <div className={`plan-view ${drawing ? 'is-drawing' : ''} ${placing ? 'is-placing' : ''}`}>
    <svg ref={svg} role="application" tabIndex={0} data-plates={plates.length} aria-label={drawing ? 'Draw a study boundary: click to add points, drag to pan, Enter or click vertex 1 to finish, Backspace to undo, Escape to cancel.' : placing ? 'Place a starting plot: click the plan where the study should sit, drag to pan, or Escape to cancel. Drag a numbered boundary vertex to reshape at any time.' : 'Site plan. Drag a numbered boundary vertex, drag the plan or slide with two fingers to pan, pinch or Ctrl-scroll to zoom.'}
      viewBox={`${center.x + pan.x - 175 / zoom} ${-center.y + pan.y - 145 / zoom} ${350 / zoom} ${290 / zoom}`}
      onPointerDown={event => {
        if (dragging.current !== null || panning.current !== null || event.button !== 0) return;
        if (event.target instanceof Element && event.target.closest('.plot-handle')) return;
        // Allow pointer drag-pan in all plan modes (including Draw and Place)
        // after PAN_SLOP_PX so touch users can pan mid-draw without losing taps.
        panning.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, startPan: { ...pan }, active: false };
        moved.current = false;
        svg.current?.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        if (dragging.current !== null) {
          if (event.pointerId !== dragging.current.pointerId) return;
          const point = toPoint(event);
          if (!point) return;
          moved.current = true;
          const next = [...scenario.plot]; next[dragging.current.index] = clampToContext(point); onPlotChange(next);
          return;
        }
        const panState = panning.current;
        if (panState) {
          if (event.pointerId !== panState.pointerId) return;
          const dx = event.clientX - panState.clientX;
          const dy = event.clientY - panState.clientY;
          if (!panState.active && Math.hypot(dx, dy) < PAN_SLOP_PX) return;
          panState.active = true;
          moved.current = true;
          const scale = screenMetresPerPx();
          setPan({
            x: panState.startPan.x - dx * scale.x,
            y: panState.startPan.y - dy * scale.y,
          });
          return;
        }
        if (drawing) {
          const point = toPoint(event);
          if (point) setCursor(point);
        }
      }}
      onPointerUp={event => {
        if (dragging.current && event.pointerId === dragging.current.pointerId) dragging.current = null;
        if (panning.current && event.pointerId === panning.current.pointerId) panning.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onPointerCancel={event => {
        if (dragging.current && event.pointerId === dragging.current.pointerId) dragging.current = null;
        if (panning.current && event.pointerId === panning.current.pointerId) panning.current = null;
      }}
      onLostPointerCapture={() => { dragging.current = null; panning.current = null; }}
      onPointerLeave={() => { if (drawing) setCursor(null); }}
      onClick={event => {
        if (moved.current) { moved.current = false; return; }
        if (placing) {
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
            onPlace(result.ring, result.road);
            onFinishPlacing();
          } else {
            setPlaceMessage(result.reason);
          }
          return;
        }
        if (!drawing || draft.length >= MAX_VERTICES) return;
        const point = toPoint(event);
        if (!point) return;
        if (!inContext(point)) {
          setDrawMessage('Outside mapped coverage — click inside Silom.');
          return;
        }
        if (draft.length >= 3 && Math.hypot(point.x - draft[0]!.x, point.y - draft[0]!.y) <= closeThresholdM) {
          finish();
          return;
        }
        const last = draft[draft.length - 1];
        if (last && Math.hypot(point.x - last.x, point.y - last.y) < MIN_VERTEX_SPACING_M) return;
        setDrawMessage(null);
        setDraft(previous => [...previous, point]);
      }}>
      <PlanContextLayers
        landUse={landUse}
        roads={roads}
        plainBuildings={plainBuildings}
        replacedBuildings={replacedBuildings}
        conflictingBuildings={conflictingBuildings}
        regionLabels={regionLabels}
        buildingLabels={buildingLabels}
        roadLabels={roadLabels}
        zoom={zoom}
      />
      <path d={pathFor(plot)} fill="#b9dda3" fillOpacity={0.16} stroke="#d6efc1" strokeWidth={0.8 / zoom} />
      {assessment?.buildable.map((polygon, index) => <path key={index} d={[polygon.outer, ...polygon.holes].map(pathFor).join(' ')} fill="#b9dda3" fillOpacity={0.23} stroke="#b4d79a" strokeWidth={0.5 / zoom} strokeDasharray={`${2 / zoom} ${2 / zoom}`} fillRule="evenodd" />)}
      {!drawing && plates.map((plate, index) => {
        const lastIndex = plates.length - 1;
        const isGround = index === 0;
        const isTop = index === lastIndex && lastIndex > 0;
        const t = lastIndex > 0 ? index / lastIndex : 0;
        const strokeWidth = isGround ? 0.95 : isTop ? 0.85 : 0.35 + 0.35 * t;
        const strokeOpacity = isGround ? 0.95 : isTop ? 1 : 0.45 + 0.45 * t;
        return <path
          key={plate.level}
          data-plate-role={isGround ? 'ground' : isTop ? 'top' : 'step'}
          d={plate.polygons.map(polygon => [polygon.outer, ...polygon.holes].map(pathFor).join(' ')).join(' ')}
          fill={isGround ? '#cdeeb0' : isTop ? '#e5f7d2' : 'none'}
          fillOpacity={isGround ? 0.46 : isTop ? 0.18 : 0}
          stroke="#7fa468"
          strokeOpacity={strokeOpacity}
          strokeWidth={strokeWidth / zoom}
          fillRule="evenodd"
        />;
      })}
      <polyline points={road.map(p => `${p.x},${-p.y}`).join(' ')} fill="none" stroke="#e8b779" strokeWidth={1.3 / zoom} strokeDasharray={`${3 / zoom} ${2 / zoom}`} />
      {!drawing && plot.map((point, index) => <g key={index} onPointerDown={event => {
        if (event.button !== 0 || dragging.current !== null) return;
        event.stopPropagation();
        dragging.current = { index, pointerId: event.pointerId };
        moved.current = false;
        svg.current?.setPointerCapture(event.pointerId);
      }} className="plot-handle">
        <circle cx={point.x} cy={-point.y} r={14 / zoom} fill="transparent" />
        <circle cx={point.x} cy={-point.y} r={3.5 / zoom} fill="#d5efbc" stroke="#101b1e" strokeWidth={0.75 / zoom} />
        <text x={point.x} y={-point.y + 1.2 / zoom} textAnchor="middle" fill="#13201b" fontSize={3.7 / zoom} pointerEvents="none">{index + 1}</text>
      </g>)}
      {drawing && <>
        <polyline points={draft.map(p => `${p.x},${-p.y}`).join(' ')} fill={draft.length > 2 ? '#c8e8ad' : 'none'} fillOpacity={0.18} stroke="#d6efc1" strokeWidth={0.9 / zoom} />
        {draft.length > 0 && cursor && (
          <line
            x1={draft[draft.length - 1]!.x}
            y1={-draft[draft.length - 1]!.y}
            x2={nearFirstVertex ? draft[0]!.x : cursor.x}
            y2={-(nearFirstVertex ? draft[0]!.y : cursor.y)}
            stroke="#d6efc1"
            strokeOpacity={0.7}
            strokeWidth={0.75 / zoom}
            strokeDasharray={`${2.5 / zoom} ${2 / zoom}`}
            pointerEvents="none"
          />
        )}
        {draft.map((p, i) => <circle
          key={i}
          cx={p.x}
          cy={-p.y}
          r={(i === 0 && nearFirstVertex ? 3 : 1.5) / zoom}
          fill={i === 0 && nearFirstVertex ? '#e9ffd6' : '#d6efc1'}
        />)}
      </>}
      {/*
        Scale bar pinned to the viewport corner in viewBox metres, tracking pan
        and zoom so panning never scrolls the scale off-screen.
      */}
      <g className="plan-scale" pointerEvents="none" transform={`translate(${center.x + pan.x + 158 / zoom - scaleM} ${-center.y + pan.y + 86 / zoom})`}>
        <line x1={0} y1={0} x2={scaleM} y2={0} stroke="#cfdcd6" strokeWidth={0.9 / zoom} />
        <line x1={0} y1={-2.5 / zoom} x2={0} y2={2.5 / zoom} stroke="#cfdcd6" strokeWidth={0.9 / zoom} />
        <line x1={scaleM} y1={-2.5 / zoom} x2={scaleM} y2={2.5 / zoom} stroke="#cfdcd6" strokeWidth={0.9 / zoom} />
        <text x={scaleM / 2} y={-5 / zoom} textAnchor="middle" fill="#cfdcd6" fontSize={7 / zoom}>{scaleM} m</text>
      </g>
    </svg>
    {drawing && <div className="drawing-toolbar">
      <span role="status">{drawMessage ?? `${draft.length} ${plural(draft.length, 'vertex', 'vertices')} · ${draft.length >= MAX_VERTICES ? `limit of ${MAX_VERTICES} reached` : draft.length >= 3 ? 'click point 1 or Enter to finish' : 'click to add'}`}</span>
      <button className="icon-button" aria-label="Undo last vertex" disabled={!draft.length} onClick={() => { setDraft(points => points.slice(0, -1)); setDrawMessage(null); }}><ArrowUUpLeftIcon /></button>
      <button className="small-button primary" disabled={draft.length < 3} onClick={finish}><CheckIcon /> Finish</button>
      <button className="icon-button" aria-label="Cancel drawing" onClick={() => { setDraft([]); setCursor(null); setDrawMessage(null); onFinishDrawing(); }}><XIcon /></button>
    </div>}
    {placing && <div className="drawing-toolbar placing-toolbar">
      {placeMessage
        ? <span role="status" className="placing-warning">{placeMessage}</span>
        : <span role="status">{focus
          ? `Moved to ${focus.name ?? 'unmapped land'}. Click the plan where the study should sit.`
          : 'Click the plan where the study should sit.'}</span>}
      <button className="icon-button" aria-label="Cancel placing" onClick={() => { setPlaceMessage(null); onFinishPlacing(); }}><XIcon /></button>
    </div>}
  </div>;
}
