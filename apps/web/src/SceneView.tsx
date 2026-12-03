import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { project } from '@sitelens/engine';
import type { Assessment, FloorPlate, Point2, Scenario, Scheme, SiteContext } from '@sitelens/domain';
import { buildEnvelopeOutline, buildMassingGeometry, makeShape, mergeAndDispose, polygonsOverlap } from './scene-geometry';

function ContextMesh({ context, origin, plot }: { context: SiteContext; origin: Scenario['origin']; plot: Point2[] }) {
  // Projected once per context. The plot moves far more often than the context
  // does, so a boundary edit must not re-project 1,600 footprints.
  const footprints = useMemo(() => context.buildings.flatMap(building => {
    const outer = building.rings[0]?.map(p => project(p, origin));
    if (!outer || outer.length < 3) return [];
    return [{
      outer,
      holes: building.rings.slice(1).map(ring => ring.map(p => project(p, origin))),
      heightM: building.heightM,
    }];
  }), [context, origin]);

  const extrude = (footprint: (typeof footprints)[number]) => {
    const geometry = new THREE.ExtrudeGeometry(makeShape({ outer: footprint.outer, holes: footprint.holes }), {
      depth: footprint.heightM, bevelEnabled: false, steps: 1, curveSegments: 1,
    });
    geometry.rotateX(-Math.PI / 2);
    return geometry;
  };

  // All mapped buildings remain visible, including those inside a study boundary.
  const buildings = useMemo(() => mergeAndDispose(footprints.map(extrude)), [footprints]);

  /*
   * Buildings that fall inside the study boundary, drawn again on top in their
   * own colour. The study is a hypothetical redevelopment and the model never
   * assumes demolition, so an existing building standing in the proposal is a
   * conflict for the user to resolve. Rendering it identically to untouched
   * context made that read as the massing clipping through scenery.
   *
   * polygonOffset lets the overlay win the depth test against the identical
   * geometry in the base mesh instead of z-fighting with it.
   */
  const overlapping = useMemo(
    () => mergeAndDispose(footprints.filter(f => polygonsOverlap(f.outer, plot)).map(extrude)),
    [footprints, plot],
  );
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
  useEffect(() => () => overlapping.dispose(), [overlapping]);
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
    <mesh geometry={overlapping} renderOrder={0}>
      <meshStandardMaterial
        color="#8a7a63" roughness={0.9} flatShading
        polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2}
      />
    </mesh>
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

function FacingRoad({ road, origin }: { road: Scenario['road']; origin: Scenario['origin'] }) {
  const geometry = useMemo(() => {
    const points = [road.a, road.b].map(p => project(p, origin));
    return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap(p => [p.x, 0.2, -p.y]), 3));
  }, [road.a, road.b, origin]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <lineSegments geometry={geometry}><lineBasicMaterial color="#e8b779" /></lineSegments>;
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
}

export function SceneView({ context, scenario, assessment, scheme, showEnvelope, showContext, cameraReset, onPlan }: SceneViewProps) {
  const inputPlot = useMemo(() => scenario.plot.map(p => project(p, scenario.origin)), [scenario.plot, scenario.origin]);
  const plot = assessment?.plot.outer ?? inputPlot;
  const center = useMemo(() => ({ x: plot.reduce((sum, p) => sum + p.x, 0) / plot.length, y: plot.reduce((sum, p) => sum + p.y, 0) / plot.length }), [plot]);
  const [contextLost, setContextLost] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  return <div className="scene-surface" data-scene-state={contextLost ? 'lost' : ready ? 'ready' : 'loading'}>
    <Canvas key={attempt} frameloop="demand" dpr={[1, 1.5]} camera={{ position: [170, 155, 195], fov: 40, near: 1, far: 3000 }} gl={{ antialias: true, alpha: false }} aria-hidden="true" onCreated={({ gl }) => { gl.domElement.setAttribute('aria-hidden', 'true'); setReady(true); }}>
      <SceneLifecycle onLost={setContextLost} />
      <color attach="background" args={['#131e23']} />
      <fog attach="fog" args={['#131e23', 450, 1250]} />
      <ambientLight intensity={1.6} />
      <directionalLight position={[100, 250, 80]} intensity={3} />
      <group position={[-center.x, 0, center.y]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center.x, -0.05, -center.y]}>
          <planeGeometry args={[1800, 1800]} /><meshStandardMaterial color="#19272c" roughness={1} />
        </mesh>
        {showContext && <ContextMesh context={context} origin={scenario.origin} plot={plot} />}
        <FacingRoad road={scenario.road} origin={scenario.origin} />
        <Boundary points={plot} valid={assessment?.findings.some(finding => finding.id === 'plot-validity' && finding.status === 'pass') ?? false} />
        <Massing plates={scheme?.floors ?? emptyPlates} />
        {showEnvelope && <Envelope plates={assessment?.envelope ?? emptyPlates} />}
      </group>
      <CameraControls reset={cameraReset} />
    </Canvas>
    <p className="sr-only">Silom massing preview. {scheme ? `${scheme.metrics.floors} floors, ${scheme.metrics.heightM.toFixed(1)} metres high.` : 'No candidate displayed.'} Exact areas and evidence are in Assessment. Edit the study in Plan.</p>
    {contextLost && <div className="scene-fallback scene-loss" role="status">
      <strong>3D rendering was interrupted.</strong><p>Your study is still available. You can continue in Plan or restart 3D.</p>
      <button className="small-button primary" onClick={onPlan}>Use plan view</button>
      <button className="text-button" onClick={() => { setContextLost(false); setReady(false); setAttempt(value => value + 1); }}>Restart 3D</button>
    </div>}
  </div>;
}
