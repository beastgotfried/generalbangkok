import { useEffect, useMemo, useRef, useState, type ComponentRef, type PointerEvent as ReactPointerEvent } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls, Sky } from '@react-three/drei';
import * as THREE from 'three';
import { intersectPolygons, polygonsArea, project, unproject } from '@sitelens/engine';
import type { Assessment, FloorPlate, LonLat, Point2, Scenario, Scheme, SiteContext } from '@sitelens/domain';
import { applyGroundContact, applyLineDashDistances, buildEnvelopeOutline, buildMassingGeometry, classifyFootprint, makeShape, mergeAndDispose, pointInRing, polygonsOverlap, REPLACED_FRACTION } from './scene-geometry';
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

/** Thickness of the flat conflict marker, metres: a footprint, not a mass. */
const CONFLICT_SLAB_M = 0.1;
/** Side of one repeat of the conflict hatch pattern, metres. */
const CONFLICT_HATCH_M = 4;

/*
 * The conflict slab carries a diagonal dash pattern baked into a tiny canvas
 * texture. The top-cap UVs of the extruded footprints are their own metre
 * coordinates, so repeating the tile every 4 m draws a world-scale hatch
 * across every conflict, which is what marks a clipped building as such even
 * when the clipped sliver itself is sub-pixel and the perimeter dashes get
 * lost against the tan at a wide zoom.
 */
function buildConflictPattern(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const paint = canvas.getContext('2d')!;
  paint.fillStyle = '#ffffff';
  paint.fillRect(0, 0, 256, 256);
  paint.strokeStyle = 'rgba(42, 32, 19, 0.8)';
  paint.lineWidth = 10;
  paint.setLineDash([46, 30]);
  const bands = [-256, -160, -64, 32, 128, 224];
  for (const offset of bands) {
    paint.beginPath();
    paint.moveTo(offset, -24);
    paint.lineTo(offset + 256, 280);
    paint.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1 / CONFLICT_HATCH_M, 1 / CONFLICT_HATCH_M);
  texture.needsUpdate = true;
  return texture;
}

function ContextMesh({ footprints, context, origin, plot }: { footprints: Footprint[]; context: SiteContext; origin: Scenario['origin']; plot: Point2[] }) {
  const extrude = (footprint: Footprint, depth: number) => {
    const geometry = new THREE.ExtrudeGeometry(makeShape({ outer: footprint.outer, holes: footprint.holes }), {
      depth, bevelEnabled: false, steps: 1, curveSegments: 1,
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
   * someone else's land.
   *
   * Drawing the untouched set as "all footprints" put the overlapping ones on
   * screen twice, solid grey underneath and tan on top. The coplanar pair
   * z-fought into dotted diagonal seams across every roof and facade, and the
   * ground outline was buried under the solid grey copy it was meant to
   * replace. Drawing every conflict as a full-height tan mass hid the
   * proposal behind someone else's tower: on the compact site the study read
   * as a plant room standing on a tan roof. A conflict is now a flat tan
   * footprint with a dashed ring over the part the boundary actually clips,
   * so the conflict and its position stay legible while the proposal stays
   * the only saturated full-height mass in the scene.
   */
  const { buildings, conflicting, conflictMarks, conflictFill, replacedOutline } = useMemo(() => {
    const plainParts: THREE.BufferGeometry[] = [];
    const slabParts: THREE.BufferGeometry[] = [];
    const fillParts: THREE.BufferGeometry[] = [];
    const dashPositions: number[] = [];
    const outlines: number[] = [];
    const pushRingSegments = (positions: number[], ring: readonly Point2[], y: number) => {
      for (let index = 0; index < ring.length; index += 1) {
        const a = ring[index]!;
        const b = ring[(index + 1) % ring.length]!;
        positions.push(a.x, y, -a.y, b.x, y, -b.y);
      }
    };
    for (const footprint of footprints) {
      const treatment = classifyFootprint(
        footprint, plot, polygonsOverlap,
        rings => polygonsArea(rings as never),
        (outer, ring) => Math.abs(polygonsArea(
          intersectPolygons([{ outer: outer as Point2[], holes: [] }], [{ outer: ring as Point2[], holes: [] }]),
        )),
      );
      if (treatment === 'plain') { plainParts.push(extrude(footprint, footprint.heightM)); continue; }
      if (treatment === 'conflicting') {
        slabParts.push(extrude(footprint, CONFLICT_SLAB_M));
        // A dashed ring around the whole footprint says a conflict exists even
        // when the clipped region is a hair-thin sliver at this zoom; the ring
        // over the clipped part says where exactly the study takes their land.
        // WebGL line widths are 1 px, so the footprint ring is drawn twice at
        // an outcrop to read as a deliberate dashed border instead of a stray
        // hairline.
        for (let index = 0; index < footprint.outer.length; index += 1) {
          const a = footprint.outer[index]!;
          const b = footprint.outer[(index + 1) % footprint.outer.length]!;
          const nx = -(b.y - a.y) / Math.hypot(b.x - a.x, b.y - a.y) * 0.12;
          const ny = (b.x - a.x) / Math.hypot(b.x - a.x, b.y - a.y) * 0.12;
          dashPositions.push(a.x, 0.18, -a.y, b.x, 0.18, -b.y);
          dashPositions.push(a.x + nx, 0.2, -a.y - ny, b.x + nx, 0.2, -b.y - ny);
        }
        const clipped = intersectPolygons(
          [{ outer: footprint.outer as Point2[], holes: [] }],
          [{ outer: plot as Point2[], holes: [] }],
        );
        for (const polygon of clipped) {
          fillParts.push(new THREE.ShapeGeometry(makeShape(polygon)));
          for (const ring of [polygon.outer, ...polygon.holes]) pushRingSegments(dashPositions, ring, 0.24);
        }
        continue;
      }
      for (let index = 0; index < footprint.outer.length; index += 1) {
        const a = footprint.outer[index]!;
        const b = footprint.outer[(index + 1) % footprint.outer.length]!;
        outlines.push(a.x, 0.14, -a.y, b.x, 0.14, -b.y);
      }
    }
    const outline = new THREE.BufferGeometry();
    outline.setAttribute('position', new THREE.Float32BufferAttribute(outlines, 3));
    const marks = new THREE.BufferGeometry();
    marks.setAttribute('position', new THREE.Float32BufferAttribute(dashPositions, 3));
    applyLineDashDistances(marks);
    return {
      buildings: applyGroundContact(mergeAndDispose(plainParts)),
      conflicting: mergeAndDispose(slabParts),
      conflictMarks: marks,
      conflictFill: mergeAndDispose(fillParts),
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
  useEffect(() => () => conflictMarks.dispose(), [conflictMarks]);
  useEffect(() => () => conflictFill.dispose(), [conflictFill]);
  useEffect(() => () => replacedOutline.dispose(), [replacedOutline]);
  useEffect(() => () => roads.dispose(), [roads]);
  const conflictPattern = useMemo(() => buildConflictPattern(), []);
  useEffect(() => () => conflictPattern.dispose(), [conflictPattern]);
  return <>
    {/*
      Context is opaque and writes depth. Drawing it transparent with depthWrite
      off blended every facade through every other one and through the study, so
      buildings stacked into translucent slabs and the envelope floated in front
      of masses that were physically nearer. That read as a rendering fault, not
      as depth. Hiding context is what the layer toggle is for.
    */}
    <mesh geometry={buildings} renderOrder={0} castShadow receiveShadow>
      <meshStandardMaterial color="#5a6a72" roughness={0.95} flatShading vertexColors />
    </mesh>
    <mesh geometry={conflicting} renderOrder={0} receiveShadow>
      <meshStandardMaterial
        color="#8a7a63" roughness={0.9} flatShading map={conflictPattern}
        polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2}
      />
    </mesh>
    <lineSegments geometry={conflictMarks} renderOrder={1}>
      <lineDashedMaterial color="#2a2013" dashSize={3.6} gapSize={2.4} transparent opacity={0.95} depthWrite={false} />
    </lineSegments>
    <mesh geometry={conflictFill} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.14, 0]} renderOrder={1}>
      <meshBasicMaterial color="#4a3d2d" transparent opacity={0.6} depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
    <lineSegments geometry={replacedOutline} renderOrder={1}>
      <lineBasicMaterial color="#9a8f7a" transparent opacity={0.65} depthWrite={false} />
    </lineSegments>
    <mesh geometry={roads} renderOrder={0}><meshBasicMaterial color="#34454b" side={THREE.DoubleSide} /></mesh>
  </>;
}

const emptyPlates: FloorPlate[] = [];
function Massing({ plates }: { plates: readonly FloorPlate[] }) {
  const geometry = useMemo(() => {
    const built = buildMassingGeometry(plates);
    applyGroundContact(built.solid);
    return built;
  }, [plates]);
  useEffect(() => () => { geometry.solid.dispose(); geometry.edges.dispose(); }, [geometry]);
  return <>
    {/*
      Stacked floor plates meet at coincident faces. polygonOffset pushes the
      solid behind its own outlines so neither the plate joins nor the edges
      z-fight into a moire stripe. The emissive tint keeps the pale green the
      most saturated surface in the scene; the grey context is deliberately
      kept mute so the found mass outranks every neighbour at any zoom.
    */}
    <mesh geometry={geometry.solid} renderOrder={1} castShadow receiveShadow>
      <meshStandardMaterial
        color="#c4e7a5" roughness={0.7} flatShading vertexColors
        emissive="#67904a" emissiveIntensity={0.28}
        polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1}
      />
    </mesh>
    <lineSegments geometry={geometry.edges} renderOrder={2}>
      <lineBasicMaterial color="#607652" transparent opacity={0.55} depthWrite={false} />
    </lineSegments>
  </>;
}

function Envelope({ plates }: { plates: readonly FloorPlate[] }) {
  const outline = useMemo(() => buildEnvelopeOutline(plates), [plates]);
  useEffect(() => () => { outline.shell.dispose(); outline.loops.dispose(); }, [outline]);
  return <>
    {/*
      One translucent closed volume instead of a hairline cage. The hairlines
      read as strands hanging beside the massing; a shell with three crisp
      loops - base, first step-back, top - reads as one drawn volume, and the
      translucent faces make it obviously not built fabric. It cannot hide the
      massing: the shell is depth-tested against the opaque proposal, so its
      faces show only where they wrap around it.
    */}
    <mesh geometry={outline.shell} renderOrder={3}>
      <meshStandardMaterial
        color="#cce0d4" transparent opacity={0.22} roughness={0.3} metalness={0.15}
        emissive="#a8c8b8" emissiveIntensity={0.4}
        depthWrite={false} side={THREE.DoubleSide}
        polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1}
      />
    </mesh>
    <lineSegments geometry={outline.loops} renderOrder={4}>
      <lineBasicMaterial color="#d7e8dd" transparent opacity={0.55} depthWrite={false} />
    </lineSegments>
  </>;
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

/** How far beyond the study the shadow camera reaches, metres. */
const SHADOW_MARGIN_M = 140;
/** How far the site glow extends past the boundary, metres. */
const SITE_GLOW_MARGIN_M = 24;

/**
 * Directional light whose shadow map covers the study and its immediate
 * neighbours, and nothing else.
 *
 * The loop is demand-driven, so dragging the camera re-renders frames with no
 * scene change; regenerating the shadow map on each of those would be the one
 * per-frame cost in the scene. autoUpdate is switched off after mount and the
 * map is refreshed only when the study, the massing, or the camera extent
 * changes, which is exactly when an unrefreshed map would be wrong.
 */
function StudyLight({ plot, plates, center, intensity }: { plot: Point2[]; plates: readonly FloorPlate[]; center: Point2; intensity: number }) {
  const light = useRef<THREE.DirectionalLight>(null);
  const extent = useMemo(() => {
    // The world origin is the study centroid; the shadow camera looks there.
    let furthest = 30;
    for (const point of plot) furthest = Math.max(furthest, Math.hypot(point.x - center.x, point.y - center.y));
    return furthest + SHADOW_MARGIN_M;
  }, [plot, center.x, center.y]);
  useEffect(() => {
    const shadow = light.current?.shadow;
    if (!shadow) return;
    shadow.autoUpdate = false;
    // VSM blurs by `radius` texels; the default 4 washes the one pass to
    // nothing on this scene, 2 keeps a readable penumbra.
    shadow.radius = 2;
    shadow.needsUpdate = true;
  }, [extent, plates, plot]);
  return <directionalLight
    ref={light}
    position={[100, 250, 80]}
    intensity={intensity}
    castShadow
    shadow-mapSize={[1024, 1024]}
    shadow-bias={-0.0004}
    shadow-normalBias={0.05}
    shadow-camera-left={-extent}
    shadow-camera-right={extent}
    shadow-camera-top={extent}
    shadow-camera-bottom={-extent}
    shadow-camera-near={20}
    shadow-camera-far={560}
  />;
}

/**
 * A soft radial wash under the study boundary.
 *
 * Zoomed out to the 900 m limit the proposal shrank into the grey context
 * and the reader could not find the study at all. A green glow over the whole
 * boundary reads at every distance, is invisible against the dark ground from
 * close orbits, and - because the material is shade-less and unfogged - never
 * fades into the distance fog that hides the far context.
 */
function SiteMarker({ plot, center }: { plot: Point2[]; center: Point2 }) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const paint = canvas.getContext('2d')!;
    const gradient = paint.createRadialGradient(128, 128, 0, 128, 128, 128);
    gradient.addColorStop(0, 'rgba(208, 232, 178, 0.5)');
    gradient.addColorStop(0.45, 'rgba(208, 232, 178, 0.28)');
    gradient.addColorStop(1, 'rgba(208, 232, 178, 0)');
    paint.fillStyle = gradient;
    paint.fillRect(0, 0, 256, 256);
    const glow = new THREE.CanvasTexture(canvas);
    // The gradient was authored in sRGB; without this the linear-space read
    // dims the green wash to near-invisible grey on this renderer.
    glow.colorSpace = THREE.SRGBColorSpace;
    glow.needsUpdate = true;
    return glow;
  }, []);
  const radius = useMemo(() => {
    let furthest = 40;
    for (const point of plot) furthest = Math.max(furthest, Math.hypot(point.x - center.x, point.y - center.y));
    return furthest + SITE_GLOW_MARGIN_M;
  }, [plot, center.x, center.y]);
  const geometry = useMemo(() => new THREE.PlaneGeometry(radius * 2, radius * 2), [radius]);
  useEffect(() => () => { texture.dispose(); geometry.dispose(); }, [texture, geometry]);
  return <mesh geometry={geometry} rotation={[-Math.PI / 2, 0, 0]} position={[center.x, 0.105, -center.y]} renderOrder={1}>
    <meshBasicMaterial map={texture} transparent depthWrite={false} toneMapped={false} />
  </mesh>;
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
    <Canvas key={attempt} shadows frameloop="demand" dpr={[1, 1.5]} camera={{ position: [170, 155, 195], fov: 40, near: 1, far: 3000 }} gl={{ antialias: true, alpha: false }} aria-hidden="true" onCreated={({ gl }) => { gl.domElement.setAttribute('aria-hidden', 'true'); /* VSM stores depth in a regular RG half-float target instead of a depth texture, which is what lets the one pass render on the software GL used for capture; PCFSoft drew nothing there. */ gl.shadowMap.type = THREE.VSMShadowMap; setReady(true); }}>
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
      <StudyLight plot={plot} plates={scheme?.floors ?? emptyPlates} center={center} intensity={mode === 'street' ? 2.2 : 3} />
      <group position={[-center.x, 0, center.y]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center.x, -0.05, -center.y]} receiveShadow>
          {/* Pavement under a sky, not a dark void under none. */}
          <planeGeometry args={[1800, 1800]} /><meshStandardMaterial color={mode === 'street' ? "#6c7a80" : "#19272c"} roughness={1} />
        </mesh>
        {showContext && <ContextMesh footprints={footprints} context={context} origin={scenario.origin} plot={plot} />}
        <FacingRoad road={scenario.road} origin={scenario.origin} />
        <SiteMarker plot={plot} center={center} />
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
