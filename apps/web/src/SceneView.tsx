import { Component, useEffect, useMemo, type ReactNode } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { project } from '@sitelens/engine';
import type { Assessment, FloorPlate, Point2, Polygon2, Scenario, Scheme, SiteContext } from '@sitelens/domain';

const makeShape = (polygon: Polygon2) => {
  const shape = new THREE.Shape(polygon.outer.map(p => new THREE.Vector2(p.x, p.y)));
  for (const hole of polygon.holes) shape.holes.push(new THREE.Path(hole.map(p => new THREE.Vector2(p.x, p.y))));
  return shape;
};
const insideRing = (point: Point2, ring: Point2[]) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};

function ContextMesh({ context, origin, plot }: { context: SiteContext; origin: Scenario['origin']; plot: Point2[] }) {
  const buildings = useMemo(() => {
    const parts: THREE.BufferGeometry[] = [];
    for (const building of context.buildings) {
      const outer = building.rings[0]?.map(p => project(p, origin));
      if (!outer || outer.length < 3) continue;
      // Hide context footprints touching the redevelopment boundary. Their source data remains intact.
      if (outer.some(p => insideRing(p, plot)) || plot.some(p => insideRing(p, outer))) continue;
      const shape = makeShape({ outer, holes: building.rings.slice(1).map(ring => ring.map(p => project(p, origin))) });
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: building.heightM, bevelEnabled: false, steps: 1, curveSegments: 1 });
      geometry.rotateX(-Math.PI / 2);
      parts.push(geometry);
    }
    const geometry = parts.length ? mergeGeometries(parts) : new THREE.BufferGeometry();
    for (const part of parts) part.dispose();
    return geometry ?? new THREE.BufferGeometry();
  }, [context, origin, plot]);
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
  useEffect(() => () => { buildings.dispose(); roads.dispose(); }, [buildings, roads]);
  return <>
    <mesh geometry={buildings}><meshStandardMaterial color="#46535b" roughness={0.95} /></mesh>
    <mesh geometry={roads}><meshBasicMaterial color="#34454b" side={THREE.DoubleSide} /></mesh>
  </>;
}

function Volume({ plate, envelope = false }: { plate: FloorPlate; envelope?: boolean }) {
  const shapes = useMemo(() => plate.polygons.map(makeShape), [plate.polygons]);
  const geometry = useMemo(() => new THREE.ExtrudeGeometry(shapes, { depth: plate.heightM, bevelEnabled: false, steps: 1, curveSegments: 1 }), [shapes, plate.heightM]);
  const edges = useMemo(() => new THREE.EdgesGeometry(geometry), [geometry]);
  useEffect(() => () => { geometry.dispose(); edges.dispose(); }, [geometry, edges]);
  return <group position={[0, plate.elevationM, 0]} rotation={[-Math.PI / 2, 0, 0]}>
    <mesh geometry={geometry} renderOrder={envelope ? 2 : 1}>
      {envelope
        ? <meshBasicMaterial color="#e0eddf" transparent opacity={0.035} depthWrite={false} side={THREE.DoubleSide} />
        : <meshStandardMaterial color="#c4e7a5" roughness={0.7} />}
    </mesh>
    <lineSegments geometry={edges}>
      <lineBasicMaterial color={envelope ? '#cce0d4' : '#607652'} transparent opacity={envelope ? 0.22 : 0.55} depthWrite={!envelope} />
    </lineSegments>
  </group>;
}

function Boundary({ points, valid }: { points: Point2[]; valid: boolean }) {
  const geometry = useMemo(() => {
    const coords = [...points, points[0]!].flatMap(p => [p.x, 0.025, -p.y]);
    return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
  }, [points]);
  const face = useMemo(() => valid ? new THREE.ShapeGeometry(makeShape({ outer: points, holes: [] })) : new THREE.BufferGeometry(), [points, valid]);
  useEffect(() => () => { geometry.dispose(); face.dispose(); }, [geometry, face]);
  return <>
    {valid && <mesh geometry={face} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
      <meshBasicMaterial color="#bddca4" transparent opacity={0.18} side={THREE.DoubleSide} depthWrite={false} />
    </mesh>}
    <lineLoop geometry={geometry}><lineBasicMaterial color="#ddf3c6" /></lineLoop>
  </>;
}

class SceneErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <div className="scene-fallback"><strong>3D is unavailable on this device.</strong><p>Switch to Plan to edit the boundary and continue the analysis.</p></div> : this.props.children;
  }
}

export function SceneView({ context, scenario, assessment, scheme, showEnvelope, showContext, cameraReset }: {
  context: SiteContext; scenario: Scenario; assessment: Assessment | null; scheme: Scheme | undefined;
  showEnvelope: boolean; showContext: boolean; cameraReset: number;
}) {
  const plot = useMemo(() => scenario.plot.map(p => project(p, scenario.origin)), [scenario.plot, scenario.origin]);
  const center = useMemo(() => ({ x: plot.reduce((sum, p) => sum + p.x, 0) / plot.length, y: plot.reduce((sum, p) => sum + p.y, 0) / plot.length }), [plot]);
  return <SceneErrorBoundary>
    <Canvas key={cameraReset} frameloop="demand" dpr={[1, 1.5]} camera={{ position: [170, 155, 195], fov: 40, near: 0.5, far: 3000 }} gl={{ antialias: true, alpha: false }} fallback={<div className="scene-fallback">WebGL is unavailable. Switch to Plan to continue.</div>}>
      <color attach="background" args={['#131e23']} />
      <fog attach="fog" args={['#131e23', 450, 1250]} />
      <ambientLight intensity={1.6} />
      <directionalLight position={[100, 250, 80]} intensity={3} />
      <group position={[-center.x, 0, center.y]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center.x, -0.05, -center.y]}>
          <planeGeometry args={[1800, 1800]} /><meshStandardMaterial color="#19272c" roughness={1} />
        </mesh>
        {showContext && <ContextMesh context={context} origin={scenario.origin} plot={plot} />}
        <Boundary points={plot} valid={assessment?.findings.some(finding => finding.id === 'plot-validity' && finding.status === 'pass') ?? false} />
        {scheme?.floors.map(plate => <Volume key={plate.level} plate={plate} />)}
        {showEnvelope && assessment?.envelope.map(plate => <Volume key={`envelope-${plate.level}`} plate={plate} envelope />)}
      </group>
      <OrbitControls makeDefault target={[0, 15, 0]} minDistance={35} maxDistance={900} maxPolarAngle={Math.PI / 2 - 0.03} enableDamping dampingFactor={0.08} />
    </Canvas>
  </SceneErrorBoundary>;
}
