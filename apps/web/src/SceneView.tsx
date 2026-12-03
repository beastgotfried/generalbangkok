import { useEffect, useMemo, useRef, useState, type ComponentRef, type PointerEvent as ReactPointerEvent } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls, Sky } from '@react-three/drei';
import * as THREE from 'three';
import { intersectPolygons, polygonsArea, project, unproject } from '@sitelens/engine';
import type { Assessment, FloorPlate, LonLat, Point2, Scenario, Scheme, SiteContext } from '@sitelens/domain';
import { buildEnvelopeOutline, buildMassingGeometry, classifyFootprint, makeShape, mergeAndDispose, pointInRing, polygonsOverlap, REPLACED_FRACTION } from './scene-geometry';
import {
  advance, buildStreetGraph, positionHeading, positionPoint, startPosition, streetName,
  type StreetPosition,
} from './street-graph';

interface Footprint {
  outer: Point2[];
  holes: Point2[][];
  heightM: number;
}

/**
 * Projected once per context. The plot moves far more often than the context
 * does, so a boundary edit must not re-project 1,600 footprints. Lifted out of
 * ContextMesh because street traversal needs the same rings to keep the camera
 * from standing inside a building.
 */
function projectFootprints(context: SiteContext, origin: Scenario['origin']): Footprint[] {
  return context.buildings.flatMap(building => {
    const outer = building.rings[0]?.map(p => project(p, origin));
    if (!outer || outer.length < 3) return [];
    return [{
      outer,
      holes: building.rings.slice(1).map(ring => ring.map(p => project(p, origin))),
      heightM: building.heightM,
    }];
  });
}

function ContextMesh({ footprints, context, origin, plot }: { footprints: Footprint[]; context: SiteContext; origin: Scenario['origin']; plot: Point2[] }) {
  const extrude = (footprint: Footprint) => {
    const geometry = new THREE.ExtrudeGeometry(makeShape({ outer: footprint.outer, holes: footprint.holes }), {
      depth: footprint.heightM, bevelEnabled: false, steps: 1, curveSegments: 1,
    });
    geometry.rotateX(-Math.PI / 2);
    return geometry;
  };

  /*
   * Every footprint gets exactly one treatment.
   *
   * A building mostly inside the boundary is not a conflict, it is the thing
   * being replaced: you cannot redevelop a plot without removing what stands
   * on it. Those are drawn as a ground outline, so what is there now stays
   * legible without competing with what is proposed. A building only clipped
   * by the boundary is a genuine conflict, because the study is taking part of
   * someone else's land; those stay solid and marked.
   *
   * Drawing the untouched set as "all footprints" put the overlapping ones on
   * screen twice, solid grey underneath and tan on top. The coplanar pair
   * z-fought into dotted diagonal seams across every roof and facade, and the
   * ground outline was buried under the solid grey copy it was meant to
   * replace, so in 79 review frames the outline treatment never appeared once
   * despite being described in the legend.
   */
  const { buildings, conflicting, replacedOutline } = useMemo(() => {
    const plain: THREE.BufferGeometry[] = [];
    const conflicts: THREE.BufferGeometry[] = [];
    const outlines: number[] = [];
    for (const footprint of footprints) {
      const treatment = classifyFootprint(
        footprint, plot, polygonsOverlap,
        rings => polygonsArea(rings as never),
        (outer, ring) => Math.abs(polygonsArea(
          intersectPolygons([{ outer: outer as Point2[], holes: [] }], [{ outer: ring as Point2[], holes: [] }]),
        )),
      );
      if (treatment === 'plain') { plain.push(extrude(footprint)); continue; }
      if (treatment === 'conflicting') { conflicts.push(extrude(footprint)); continue; }
      for (let index = 0; index < footprint.outer.length; index += 1) {
        const a = footprint.outer[index]!;
        const b = footprint.outer[(index + 1) % footprint.outer.length]!;
        outlines.push(a.x, 0.14, -a.y, b.x, 0.14, -b.y);
      }
    }
    const outline = new THREE.BufferGeometry();
    outline.setAttribute('position', new THREE.Float32BufferAttribute(outlines, 3));
    return {
      buildings: mergeAndDispose(plain),
      conflicting: mergeAndDispose(conflicts),
      replacedOutline: outline,
    };
  }, [footprints, plot]);
  const roads = useMemo(() => {
    const positions: number[] = [];
    for (const road of context.roads) {
      const line = road.line.map(p => project(p, origin));
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1]!, b = line[i]!;
        const distance = Math.hypot(b.x - a.x, b.y - a.y);
        if (distance < 0.01) continue;
        const nx = -(b.y - a.y) / distance * road.widthM / 2;
        const ny = (b.x - a.x) / distance * road.widthM / 2;
        const points = [
          [a.x + nx, 0.09, -a.y - ny], [a.x - nx, 0.09, -a.y + ny],
          [b.x - nx, 0.09, -b.y + ny], [b.x + nx, 0.09, -b.y - ny],
        ];
        for (const idx of [0, 1, 2, 0, 2, 3]) positions.push(...points[idx]!);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    return geometry;
  }, [context, origin]);
  useEffect(() => () => buildings.dispose(), [buildings]);
  useEffect(() => () => conflicting.dispose(), [conflicting]);
  useEffect(() => () => replacedOutline.dispose(), [replacedOutline]);
  useEffect(() => () => roads.dispose(), [roads]);
  return <>
    {/*
      Context is opaque and writes depth. Drawing it transparent with depthWrite
      off blended every facade through every other one and through the study, so
      buildings stacked into translucent slabs and the envelope floated in front
      of masses that were physically nearer. That read as a rendering fault, not
      as depth. Hiding context is what the layer toggle is for.
    */}
    <mesh geometry={buildings} renderOrder={0}>
      <meshStandardMaterial color="#5a6a72" roughness={0.95} flatShading />
    </mesh>
    <mesh geometry={conflicting} renderOrder={0}>
      <meshStandardMaterial
        color="#8a7a63" roughness={0.9} flatShading
        polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2}
      />
    </mesh>
    <lineSegments geometry={replacedOutline} renderOrder={1}>
      <lineBasicMaterial color="#9a8f7a" transparent opacity={0.65} depthWrite={false} />
    </lineSegments>
    <mesh geometry={roads} renderOrder={0}><meshBasicMaterial color="#34454b" side={THREE.DoubleSide} /></mesh>
  </>;
}

const emptyPlates: FloorPlate[] = [];
function Massing({ plates }: { plates: readonly FloorPlate[] }) {
  const geometry = useMemo(() => buildMassingGeometry(plates), [plates]);
  useEffect(() => () => { geometry.solid.dispose(); geometry.edges.dispose(); }, [geometry]);
  return <>
    {/*
      Stacked floor plates meet at coincident faces. polygonOffset pushes the
      solid behind its own outlines so neither the plate joins nor the edges
      z-fight into a moire stripe.
    */}
    <mesh geometry={geometry.solid} renderOrder={1}>
      <meshStandardMaterial
        color="#c4e7a5" roughness={0.7} flatShading
        polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1}
      />
    </mesh>
    <lineSegments geometry={geometry.edges} renderOrder={2}>
      <lineBasicMaterial color="#607652" transparent opacity={0.55} depthWrite={false} />
    </lineSegments>
  </>;
}

function Envelope({ plates }: { plates: readonly FloorPlate[] }) {
  const geometry = useMemo(() => buildEnvelopeOutline(plates), [plates]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <lineSegments geometry={geometry} renderOrder={3}>
    <lineBasicMaterial color="#cce0d4" transparent opacity={0.5} depthWrite={false} />
  </lineSegments>;
}

function Boundary({ points, valid }: { points: Point2[]; valid: boolean }) {
  const geometry = useMemo(() => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap(p => [p.x, 0.15, -p.y]), 3)), [points]);
  const face = useMemo(() => valid ? new THREE.ShapeGeometry(makeShape({ outer: points, holes: [] })) : new THREE.BufferGeometry(), [points, valid]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => face.dispose(), [face]);
  return <>
    {valid && <mesh geometry={face} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.12, 0]}>
      <meshBasicMaterial color="#bddca4" transparent opacity={0.18} side={THREE.DoubleSide} depthWrite={false} />
    </mesh>}
    <lineLoop geometry={geometry}><lineBasicMaterial color="#ddf3c6" /></lineLoop>
  </>;
}

/** How wide the facing-frontage marker is drawn, metres. */
const FRONTAGE_BAND_M = 1.6;

/*
 * A one-pixel line laid on the ground plane z-fought with it and broke into a
 * dashed trail that read as a stray mark across empty space. The frontage is
 * drawn as a narrow band instead: it sits in the scene at a real width, so it
 * stays solid at every zoom and reads as a marked edge of the road.
 */
function FacingRoad({ road, origin }: { road: Scenario['road']; origin: Scenario['origin'] }) {
  const geometry = useMemo(() => {
    const [a, b] = [road.a, road.b].map(p => project(p, origin)) as [Point2, Point2];
    const span = Math.hypot(b.x - a.x, b.y - a.y);
    const geo = new THREE.BufferGeometry();
    if (span < 1e-6) return geo;
    const nx = (-(b.y - a.y) / span) * (FRONTAGE_BAND_M / 2);
    const ny = ((b.x - a.x) / span) * (FRONTAGE_BAND_M / 2);
    const corners = [
      [a.x + nx, 0.2, -a.y - ny], [a.x - nx, 0.2, -a.y + ny],
      [b.x - nx, 0.2, -b.y + ny], [b.x + nx, 0.2, -b.y - ny],
    ];
    const positions: number[] = [];
    for (const index of [0, 1, 2, 0, 2, 3]) positions.push(...corners[index]!);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    return geo;
  }, [road.a, road.b, origin]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh geometry={geometry} renderOrder={1}>
    <meshBasicMaterial color="#e8b779" side={THREE.DoubleSide} depthWrite={false} />
  </mesh>;
}

function SceneLifecycle({ onLost }: { onLost: (lost: boolean) => void }) {
  const { gl, invalidate } = useThree();
  useEffect(() => {
    const canvas = gl.domElement;
    const lost = (event: Event) => { event.preventDefault(); onLost(true); };
    const restored = () => { onLost(false); invalidate(); };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
    };
  }, [gl, invalidate, onLost]);
  return null;
}

/**
 * Eye-level camera for street traversal. The walker's position comes from the
 * street graph in local metres, and the scene group is offset by the study
 * centre, so the same offset is applied here. Both derive from one origin,
 * which is what keeps the walker aligned with the massing at every step.
 */
function StreetCamera({ point, yaw, centre }: { point: Point2; yaw: number; centre: Point2 }) {
  const { camera, invalidate } = useThree();
  useEffect(() => {
    camera.position.set(point.x - centre.x, EYE_HEIGHT_M, -point.y + centre.y);
    camera.lookAt(
      camera.position.x + Math.cos(yaw) * 25,
      EYE_HEIGHT_M,
      camera.position.z - Math.sin(yaw) * 25,
    );
    if (camera instanceof THREE.PerspectiveCamera) {
      // A 1 m near plane clips the pavement you are standing on.
      camera.near = 0.2;
      camera.fov = 72;
      camera.updateProjectionMatrix();
    }
    invalidate();
  }, [camera, invalidate, point.x, point.y, yaw, centre.x, centre.y]);
  return null;
}

function CameraControls({ reset }: { reset: number }) {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const { camera, invalidate } = useThree();
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    camera.position.set(170, 155, 195);
    controls.current?.target.set(0, 15, 0);
    controls.current?.update();
    invalidate();
  }, [reset, camera, invalidate]);
  return <OrbitControls ref={controls} makeDefault target={[0, 15, 0]} minDistance={35} maxDistance={900} maxPolarAngle={Math.PI / 2 - 0.03} enableDamping={!reducedMotion} dampingFactor={0.08} />;
}

export interface SceneViewProps {
  context: SiteContext; scenario: Scenario; assessment: Assessment | null; scheme: Scheme | undefined;
  showEnvelope: boolean; showContext: boolean; cameraReset: number; onPlan: () => void;
  mode?: '3d' | 'street';
  /** Reports the walker so the minimap can show where the view is standing. */
  onWalk?: (walk: { position: LonLat; yaw: number } | null) => void;
}

/** Standing eye height, metres. */
const EYE_HEIGHT_M = 1.7;
/** One pace per key press, and a longer stride with shift held. */
const STEP_M = 7;
const STRIDE_M = 22;
const TURN_RAD = Math.PI / 12;
/** How far back along the street to stand so the study fits in the frame. */
const VIEWING_DISTANCE_M = 45;
/** How far a drag of one pixel turns the view, radians. */
const DRAG_RAD_PER_PX = 0.0045;
/*
 * How far one pixel of trackpad slide walks, metres. A two-finger sweep is a
 * few hundred pixels, so this makes one sweep about two paces: the walk stays
 * a stroll, and the trackpad's momentum coast covers a pace or two at most.
 */
const WHEEL_M_PER_PX = 0.04;
/** Mouse wheels report lines, trackpads report pixels; one line is this many pixels. */
const WHEEL_PX_PER_LINE = 30;
/*
 * Press-and-hold walks forward, and a drag turns. Both begin with one finger
 * down, so they have to be told apart or every attempt to look around would
 * also set off walking. A press only becomes a walk once it has stayed inside
 * the slop for the delay; moving further than the slop first commits the
 * gesture to turning, and the two can never run at once.
 *
 * 320 ms rather than something twitchier: at 260 ms an ordinary slightly slow
 * click started walking, which is the wrong answer to a click. It wants to be
 * long enough that a deliberate hold is unambiguous and short enough that the
 * hold still feels immediate.
 */
const HOLD_DELAY_MS = 320;
const HOLD_SLOP_PX = 6;
/** Walking speed while held. A pace is too slow to cross a block to look at. */
const HOLD_SPEED_M_PER_S = 18;

function insideAnyBuilding(point: Point2, footprints: readonly Footprint[]): boolean {
  return footprints.some(footprint => pointInRing(point, footprint.outer));
}

export function SceneView({ context, scenario, assessment, scheme, showEnvelope, showContext, cameraReset, onPlan, mode = '3d', onWalk }: SceneViewProps) {
  const inputPlot = useMemo(() => scenario.plot.map(p => project(p, scenario.origin)), [scenario.plot, scenario.origin]);
  const plot = assessment?.plot.outer ?? inputPlot;
  const center = useMemo(() => ({ x: plot.reduce((sum, p) => sum + p.x, 0) / plot.length, y: plot.reduce((sum, p) => sum + p.y, 0) / plot.length }), [plot]);
  const footprints = useMemo(() => projectFootprints(context, scenario.origin), [context, scenario.origin]);
  const [contextLost, setContextLost] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);

  // The walkable network is derived only when street mode is on, so orbiting
  // never pays to build it.
  const graph = useMemo(
    () => (mode === 'street' ? buildStreetGraph(context, scenario.origin) : null),
    [mode, context, scenario.origin],
  );
  const [walk, setWalk] = useState<{ position: StreetPosition; yaw: number } | null>(null);
  useEffect(() => {
    if (!graph) { setWalk(null); return; }
    const start = startPosition(graph, center);
    if (!start) { setWalk(null); return; }
    /*
     * The nearest street point to the study is often the service road the plot
     * stands on, which puts the camera inside the proposal with its near face
     * filling the frame. Back up the network until the study is far enough to
     * look at, then turn to face it: arriving along whichever edge happened to
     * snap would leave the proposal behind the walker.
     */
    let position = start;
    const stand = positionPoint(graph, position);
    const away = Math.atan2(stand.y - center.y, stand.x - center.x);
    /*
     * Measuring to the centroid put the camera against the facade on a deep
     * plot: 45 m to the centre of a 70 m plot is 10 m from its near face. Back
     * off far enough to clear the boundary itself, then add the viewing
     * distance, so the whole study fits whatever shape it is.
     */
    const plotRadiusM = Math.max(...plot.map(p => Math.hypot(p.x - center.x, p.y - center.y)));
    const standOffM = plotRadiusM + VIEWING_DISTANCE_M;
    for (let retreat = 0; retreat < 24; retreat += 1) {
      const here = positionPoint(graph, position);
      if (Math.hypot(here.x - center.x, here.y - center.y) >= standOffM) break;
      position = advance(graph, position, 10, away);
    }
    /*
     * A road centreline can run through a mapped building footprint, and the
     * first frame then filled with the inside face of a wall. Step along the
     * street until the camera is standing in the open.
     */
    for (let clear = 0; clear < 12; clear += 1) {
      const here = positionPoint(graph, position);
      if (!insideAnyBuilding(here, footprints)) break;
      position = advance(graph, position, STEP_M, away);
    }
    const viewpoint = positionPoint(graph, position);
    const toStudy = Math.atan2(center.y - viewpoint.y, center.x - viewpoint.x);
    const yaw = Math.hypot(center.x - viewpoint.x, center.y - viewpoint.y) > 1
      ? toStudy
      : positionHeading(graph, position);
    setWalk({ position, yaw });
    /*
     * Deliberately not keyed on the study. Depending on centre, plot or
     * footprints sent the walker back to the start on every edit: 300 steps up
     * Surawong Road were undone by one click on Office, and the street name
     * changed under a camera that had not moved. The viewpoint is recomputed
     * only on entering Street or on an explicit camera reset; the scene around
     * the walker still updates, because only this starting position is pinned.
     */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, cameraReset]);
  useEffect(() => {
    if (!graph) return;
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (!['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(key)) return;
      const target = event.target as HTMLElement | null;
      if (target && /^(input|textarea|select)$/i.test(target.tagName)) return;
      event.preventDefault();
      const step = event.shiftKey ? STRIDE_M : STEP_M;
      setWalk(current => {
        if (!current) return current;
        if (key === 'arrowup' || key === 'w') {
          return { ...current, position: advance(graph, current.position, step, current.yaw) };
        }
        if (key === 'arrowdown' || key === 's') {
          return { ...current, position: advance(graph, current.position, -step, current.yaw) };
        }
        const turn = key === 'arrowleft' || key === 'a' ? TURN_RAD : -TURN_RAD;
        return { ...current, yaw: current.yaw + turn };
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [graph]);
  const walkPoint = graph && walk ? positionPoint(graph, walk.position) : null;
  const walkStreet = graph && walk ? streetName(graph, walk.position) : null;
  useEffect(() => {
    if (!onWalk) return;
    onWalk(walkPoint && walk
      ? { position: unproject(walkPoint, scenario.origin), yaw: walk.yaw }
      : null);
  }, [onWalk, walkPoint?.x, walkPoint?.y, walk?.yaw, scenario.origin]);
  /*
   * Dragging did nothing in street mode, so the only way to look around was
   * the arrow keys. Horizontal drag turns the view; the walk stays locked to
   * the street network, which is what keeps the camera aligned with the model.
   */
  /*
   * Entering Street left focus wherever it was. With a slider focused the
   * arrow keys changed Target storeys from 16 to 18 while the HUD said they
   * walk, and the walk never moved. Street takes focus so its own keys are the
   * ones that answer.
   */
  const surfaceRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (mode !== 'street') return;
    surfaceRef.current?.focus({ preventScroll: true });
  }, [mode]);
  /*
   * A two-finger trackpad slide reaches the page as wheel events, and in
   * Street mode those were dead: traversal was keyboard-only, so a reader on
   * a laptop had to step pixel by pixel with the arrows instead of walking.
   * The vertical slide advances along the street and the horizontal slide
   * turns, both with no click at all, which is the "hover" the trackpad
   * gives. Pinch gestures arrive with ctrl held and are left to the browser,
   * because eye-level walking has no zoom to give them.
   */
  useEffect(() => {
    if (mode !== 'street') return;
    const surface = surfaceRef.current;
    if (!surface) return;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || !graph) return;
      event.preventDefault();
      const perPixel = event.deltaMode === 1 ? WHEEL_PX_PER_LINE : 1;
      const strides = event.shiftKey ? STRIDE_M / STEP_M : 1;
      const metres = -event.deltaY * perPixel * WHEEL_M_PER_PX * strides;
      const turn = -event.deltaX * perPixel * DRAG_RAD_PER_PX;
      setWalk(current => (current ? {
        position: metres ? advance(graph, current.position, metres, current.yaw) : current.position,
        yaw: turn ? current.yaw + turn : current.yaw,
      } : current));
    };
    // React attaches wheel as a passive listener, where preventDefault is
    // ignored; native registration keeps the page from scrolling mid-slide.
    surface.addEventListener('wheel', onWheel, { passive: false });
    return () => surface.removeEventListener('wheel', onWheel);
  }, [mode, graph]);

  /*
   * One pointer, two gestures, decided once per press and never shared:
   * 'turning' after the finger leaves the slop, 'walking' after it has stayed
   * inside the slop for the delay. Until one of those happens the gesture is
   * undecided and does nothing, which is what stops a look-around from also
   * setting off a walk.
   */
  const gesture = useRef<{
    x: number; yaw: number; mode: 'undecided' | 'turning' | 'walking';
    timer: number; frame: number; last: number;
  } | null>(null);

  const endGesture = () => {
    const current = gesture.current;
    if (!current) return;
    window.clearTimeout(current.timer);
    cancelAnimationFrame(current.frame);
    gesture.current = null;
  };
  useEffect(() => endGesture, [mode]);

  const streetDrag = mode === 'street' && walk && graph ? {
    onPointerDown: (event: ReactPointerEvent) => {
      endGesture();
      const step = (now: number) => {
        const state = gesture.current;
        if (!state || state.mode !== 'walking') return;
        const seconds = Math.min(0.1, (now - state.last) / 1000);
        state.last = now;
        setWalk(current => (current ? {
          ...current,
          position: advance(graph, current.position, HOLD_SPEED_M_PER_S * seconds, current.yaw),
        } : current));
        state.frame = requestAnimationFrame(step);
      };
      const timer = window.setTimeout(() => {
        const state = gesture.current;
        if (!state || state.mode !== 'undecided') return;
        state.mode = 'walking';
        state.last = performance.now();
        state.frame = requestAnimationFrame(step);
      }, HOLD_DELAY_MS);
      gesture.current = { x: event.clientX, yaw: walk.yaw, mode: 'undecided', timer, frame: 0, last: 0 };
      (event.target as Element).setPointerCapture?.(event.pointerId);
    },
    onPointerMove: (event: ReactPointerEvent) => {
      const state = gesture.current;
      if (!state) return;
      const travelled = event.clientX - state.x;
      if (state.mode === 'undecided') {
        if (Math.abs(travelled) < HOLD_SLOP_PX) return;
        state.mode = 'turning';
        window.clearTimeout(state.timer);
      }
      if (state.mode !== 'turning') return;
      const yaw = state.yaw - travelled * DRAG_RAD_PER_PX;
      setWalk(current => (current ? { ...current, yaw } : current));
    },
    onPointerUp: (event: ReactPointerEvent) => {
      endGesture();
      (event.target as Element).releasePointerCapture?.(event.pointerId);
    },
    onPointerCancel: () => endGesture(),
  } : {};

  return <div
    ref={surfaceRef}
    className="scene-surface"
    data-scene-state={contextLost ? 'lost' : ready ? 'ready' : 'loading'}
    tabIndex={mode === 'street' ? 0 : undefined}
    role={mode === 'street' ? 'application' : undefined}
    aria-label={mode === 'street' ? 'Street view. Press and hold to walk forward, drag to look around, slide with two fingers, or use the arrow keys to walk and turn.' : undefined}
    style={mode === 'street' ? { cursor: 'grab', touchAction: 'none' } : undefined}
    {...streetDrag}
  >
    <Canvas key={attempt} frameloop="demand" dpr={[1, 1.5]} camera={{ position: [170, 155, 195], fov: 40, near: 1, far: 3000 }} gl={{ antialias: true, alpha: false }} aria-hidden="true" onCreated={({ gl }) => { gl.domElement.setAttribute('aria-hidden', 'true'); setReady(true); }}>
      <SceneLifecycle onLost={setContextLost} />
      {/*
        At eye height the ground used to meet the background with no horizon,
        so the far city ended in black and the view read as a void. A sky gives
        the street a horizon to stand against, and the fog is matched to it so
        distance fades into sky rather than into nothing.
      */}
      {/*
        Keyed on the mode. Changing only the args of an attached object leaves
        the already-attached instance in place, so switching to Street kept the
        dark orbit background: the sky dome covered it ahead and the rest of
        the view ended in black.
      */}
      <color key={`bg-${mode}`} attach="background" args={[mode === 'street' ? '#9fb6c4' : '#131e23']} />
      <fog key={`fog-${mode}`} attach="fog" args={mode === 'street' ? ['#9fb6c4', 120, 900] : ['#131e23', 450, 1250]} />
      {/*
        Sky sits at 450,000 units by default, far beyond the 3,000-unit far
        plane, so the dome was clipped away at most headings and the street
        ended in a black void. Keep it inside the frustum.
      */}
      {mode === 'street' && <Sky distance={1800} sunPosition={[90, 42, 70]} turbidity={7} rayleigh={1.4} />}
      {/*
        A facade turned away from the sun had only flat ambient to light it, so
        at eye level a near building filled the frame as an almost black plane.
        A hemisphere light gives surfaces the sky above and the ground below,
        which is what separates one wall from the next in a dense street.
      */}
      <ambientLight intensity={mode === 'street' ? 0.9 : 1.4} />
      <hemisphereLight
        key={`hemi-${mode}`}
        args={mode === 'street' ? ['#cfe2ee', '#79838a', 2.6] : ['#43606b', '#141e22', 1.1]}
      />
      <directionalLight position={[100, 250, 80]} intensity={mode === 'street' ? 2.2 : 3} />
      <group position={[-center.x, 0, center.y]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center.x, -0.05, -center.y]}>
          {/* Pavement under a sky, not a dark void under none. */}
          <planeGeometry args={[1800, 1800]} /><meshStandardMaterial color={mode === 'street' ? "#6c7a80" : "#19272c"} roughness={1} />
        </mesh>
        {showContext && <ContextMesh footprints={footprints} context={context} origin={scenario.origin} plot={plot} />}
        <FacingRoad road={scenario.road} origin={scenario.origin} />
        <Boundary points={plot} valid={assessment?.findings.some(finding => finding.id === 'plot-validity' && finding.status === 'pass') ?? false} />
        <Massing plates={scheme?.floors ?? emptyPlates} />
        {showEnvelope && <Envelope plates={assessment?.envelope ?? emptyPlates} />}
      </group>
      {mode === 'street' && walkPoint
        ? <StreetCamera point={walkPoint} yaw={walk!.yaw} centre={center} />
        : <CameraControls reset={cameraReset} />}
    </Canvas>
    {mode === 'street' && <div className="street-hud">
      <strong>{walkStreet ?? 'Off the mapped network'}</strong>
      <span>Press and hold to walk · drag to look · two-finger slide to walk and turn · arrows step</span>
    </div>}
    <p className="sr-only">Silom massing preview.{mode === 'street' && walkStreet ? ` Standing on ${walkStreet} at eye height.` : ''} {scheme ? `${scheme.metrics.floors} floors, ${scheme.metrics.heightM.toFixed(1)} metres high.` : 'No candidate displayed.'} Exact areas and evidence are in Assessment. Edit the study in Plan.</p>
    {contextLost && <div className="scene-fallback scene-loss" role="status">
      <strong>3D rendering was interrupted.</strong><p>Your study is still available. You can continue in Plan or restart 3D.</p>
      <button className="small-button primary" onClick={onPlan}>Use plan view</button>
      <button className="text-button" onClick={() => { setContextLost(false); setReady(false); setAttempt(value => value + 1); }}>Restart 3D</button>
    </div>}
  </div>;
}
