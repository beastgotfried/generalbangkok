import { useEffect, useMemo, useRef, useState, type ComponentRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls, Sky } from '@react-three/drei';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { boundsOverlap, intersectPolygons, pointInRing, polygonsArea, project, ringBounds, ringCentroid, unproject } from '@sitelens/engine';
import type { Assessment, Bounds2, FloorPlate, LandUseClass, Point2, Polygon2, Scenario, Scheme, SiteContext } from '@sitelens/domain';
import { applyLineDashDistances, buildingTintHex, buildEnvelopeOutline, buildLandUseGeometry, buildMassingGeometry, classifyFootprint, makeShape, mergeAndDispose, polygonsOverlap, splitRoofAndWalls } from './scene-geometry';
import {
  advance, advanceAvoiding, buildStreetGraph, positionHeading, positionPoint, startPosition, streetName,
  type StreetPosition, type WalkerPose,
} from './street-graph';
import { SpatialGrid, WHEEL_PX_PER_LINE } from './spatial-index';

interface Footprint {
  outer: Point2[];
  holes: Point2[][];
  heightM: number;
  bounds: Bounds2;
  landUseClass: LandUseClass | null;
  seed: number;
}

/**
 * Projected once per context. The plot moves far more often than the context
 * does, so a boundary edit must not re-project 1,600 footprints. Lifted out of
 * ContextMesh because street traversal needs the same rings to keep the camera
 * from standing inside a building.
 */
function projectFootprints(context: SiteContext, origin: Scenario['origin']): Footprint[] {
  const landUseAreas = (context.landUse ?? []).flatMap((area, order) => {
    const outer = area.rings[0]?.map(p => project(p, origin));
    if (!outer || outer.length < 3) return [];
    const bounds = ringBounds(outer);
    if (!bounds) return [];
    return [{
      klass: area.class,
      order,
      outer,
      holes: area.rings.slice(1).map(ring => ring.map(p => project(p, origin))),
      bounds,
    }];
  });
  const luGrid = new SpatialGrid<(typeof landUseAreas)[number]>(60);
  for (const area of landUseAreas) luGrid.insert(area.bounds, area);

  return context.buildings.flatMap((building, idx) => {
    const outer = building.rings[0]?.map(p => project(p, origin));
    if (!outer || outer.length < 3) return [];
    const bounds = ringBounds(outer);
    if (!bounds) return [];
    const centroid = ringCentroid(outer);
    let bestClass: LandUseClass | null = null;
    let bestOrder = -1;
    for (const candidate of luGrid.queryPoint(centroid)) {
      if (candidate.order <= bestOrder) continue;
      if (pointInRing(centroid, candidate.outer) && !candidate.holes.some(h => pointInRing(centroid, h))) {
        bestOrder = candidate.order;
        bestClass = candidate.klass;
      }
    }
    const seed = Math.abs(Math.round(centroid.x * 13 + centroid.y * 31 + idx * 7));
    return [{
      outer,
      holes: building.rings.slice(1).map(ring => ring.map(p => project(p, origin))),
      heightM: building.heightM,
      bounds,
      landUseClass: bestClass,
      seed,
    }];
  });
}

/**
 * Procedural city facade window texture + warm interior emissive map.
 * Tile represents 8 bays (24 m wide) x 8 storeys (25.6 m tall) so world-metre
 * UVs produce crisp, realistic architectural windows with zero external assets.
 */
function buildCityWindowTextures(): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const size = 512;
  const cols = 8;
  const rows = 8;
  const cellW = size / cols;
  const cellH = size / rows;

  const diffuseCanvas = document.createElement('canvas');
  diffuseCanvas.width = size;
  diffuseCanvas.height = size;
  const d = diffuseCanvas.getContext('2d')!;

  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = size;
  emissiveCanvas.height = size;
  const e = emissiveCanvas.getContext('2d')!;

  // Base architectural cladding (white-neutral so vertexColors tint cleanly)
  d.fillStyle = '#dde3e6';
  d.fillRect(0, 0, size, size);
  e.fillStyle = '#000000';
  e.fillRect(0, 0, size, size);

  // Subtle floor slab spandrel bands
  for (let row = 0; row < rows; row += 1) {
    const y = row * cellH;
    d.fillStyle = '#c8d1d6';
    d.fillRect(0, y, size, 12);
    d.fillStyle = '#eef2f4';
    d.fillRect(0, y + 12, size, 3);
  }

  let state = 133791;
  const rand = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };

  const warmGlows = ['#ffd68a', '#ffe7b3', '#ffca72', '#fff0cc', '#b9e3ff'];

  for (let row = 0; row < rows; row += 1) {
    // Occasional continuous office floor strip
    const floorLitBias = rand() < 0.24 ? 0.65 : 0.34;
    for (let col = 0; col < cols; col += 1) {
      const x = col * cellW;
      const y = row * cellH;
      const padX = 8;
      const padTop = 18;
      const padBottom = 8;
      const w = cellW - padX * 2;
      const h = cellH - padTop - padBottom;

      const litRoll = rand();
      const isLit = litRoll < floorLitBias;

      // Dark architectural glass mullion frame
      d.fillStyle = '#47565e';
      d.fillRect(x + padX - 2, y + padTop - 2, w + 4, h + 4);

      if (isLit) {
        const glow = warmGlows[Math.floor(rand() * warmGlows.length)]!;
        const brightness = 0.65 + rand() * 0.35;
        d.fillStyle = '#d7e2e4';
        d.fillRect(x + padX, y + padTop, w, h);

        // Warm interior gradient inside the lit pane
        const grad = e.createLinearGradient(0, y + padTop, 0, y + padTop + h);
        grad.addColorStop(0, glow);
        grad.addColorStop(1, '#b8823c');
        e.globalAlpha = brightness;
        e.fillStyle = grad;
        e.fillRect(x + padX, y + padTop, w, h);
        // Subtle vertical window divider inside bay
        e.globalAlpha = 0.35;
        e.fillStyle = '#101418';
        e.fillRect(x + padX + w * 0.5 - 1, y + padTop, 2, h);
        e.globalAlpha = 1;
      } else {
        // Unlit architectural glass with subtle sky reflection gradient
        const glass = d.createLinearGradient(0, y + padTop, 0, y + padTop + h);
        glass.addColorStop(0, '#788c98');
        glass.addColorStop(0.55, '#596b75');
        glass.addColorStop(1, '#4c5d66');
        d.fillStyle = glass;
        d.fillRect(x + padX, y + padTop, w, h);
      }

      // Crisp mullion divider
      d.fillStyle = '#3d4c54';
      d.fillRect(x + padX + w * 0.5 - 1, y + padTop, 2, h);
    }
  }

  const setup = (canvas: HTMLCanvasElement) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1 / 24, 1 / 25.6);
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  };
  return { map: setup(diffuseCanvas), emissiveMap: setup(emissiveCanvas) };
}

/**
 * Procedural architectural curtain-wall facade for the hero proposed building.
 * Bright slab spandrels + sunlit architectural glass keep the study concept
 * unmistakable against the darker, warmer-lit Silom context.
 */
function buildProposalWindowTextures(floorHeightM: number): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const size = 256;
  const cols = 4;
  const rows = 4;
  const cellW = size / cols;
  const cellH = size / rows;

  const dCanvas = document.createElement('canvas');
  dCanvas.width = size;
  dCanvas.height = size;
  const d = dCanvas.getContext('2d')!;

  const eCanvas = document.createElement('canvas');
  eCanvas.width = size;
  eCanvas.height = size;
  const e = eCanvas.getContext('2d')!;

  // Luminous pale architectural slab edge
  d.fillStyle = '#e4f5d2';
  d.fillRect(0, 0, size, size);
  e.fillStyle = '#3b582c';
  e.fillRect(0, 0, size, size);

  let state = 42019;
  const rand = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };

  for (let row = 0; row < rows; row += 1) {
    const y = row * cellH;
    // Crisp slab band at each storey line
    d.fillStyle = '#f2fbe6';
    d.fillRect(0, y, size, 12);
    e.fillStyle = '#5c7e47';
    e.fillRect(0, y, size, 12);

    for (let col = 0; col < cols; col += 1) {
      const x = col * cellW;
      const padX = 5;
      const padTop = 14;
      const padBottom = 4;
      const w = cellW - padX * 2;
      const h = cellH - padTop - padBottom;

      // Sleek architectural glazing pane
      const glass = d.createLinearGradient(0, y + padTop, 0, y + padTop + h);
      glass.addColorStop(0, '#c6e8ad');
      glass.addColorStop(1, '#98c488');
      d.fillStyle = glass;
      d.fillRect(x + padX, y + padTop, w, h);

      // Subtle warm-sage interior illumination
      const lit = rand() < 0.58;
      e.fillStyle = lit ? '#b8d99a' : '#587846';
      e.fillRect(x + padX, y + padTop, w, h);
    }
  }

  const repeatY = 1 / (Math.max(2.4, floorHeightM) * rows);
  const setup = (canvas: HTMLCanvasElement) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1 / 12, repeatY);
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  };
  return { map: setup(dCanvas), emissiveMap: setup(eCanvas) };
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

function LandUseGround({ context, origin, mode }: { context: SiteContext; origin: Scenario['origin']; mode: '3d' | 'street' }) {
  const landUse = useMemo(() => buildLandUseGeometry(context.landUse ?? [], origin), [context.landUse, origin]);
  useEffect(() => () => landUse.dispose(), [landUse]);
  return (
    /* Non-overlapping clipped land-use polygons at y=0.01: lit matte material
       receives building shadows without z-fighting roads (0.09 m) or slabs. */
    <mesh geometry={landUse} renderOrder={-1} receiveShadow>
      <meshLambertMaterial
        vertexColors
        transparent
        opacity={mode === 'street' ? 0.7 : 0.76}
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

function ContextMesh({ footprints, context, origin, plot, mode }: { footprints: Footprint[]; context: SiteContext; origin: Scenario['origin']; plot: Point2[]; mode: '3d' | 'street' }) {
  const extrude = (footprint: Footprint, depth: number) => {
    const geometry = new THREE.ExtrudeGeometry(makeShape({ outer: footprint.outer, holes: footprint.holes }), {
      depth, bevelEnabled: false, steps: 1, curveSegments: 1,
    });
    geometry.rotateX(-Math.PI / 2);
    return geometry;
  };
  // Extrude and split each context building into matte roof + metre-aligned
  // facade walls once per snapshot so plot edits never rebuild 1,600+ meshes.
  const cachedPlainGeoms = useMemo(
    () => footprints.map(footprint => {
      const raw = extrude(footprint, footprint.heightM);
      const tint = buildingTintHex(footprint.heightM, footprint.landUseClass, footprint.seed);
      const split = splitRoofAndWalls(raw, tint, (footprint.seed % 8) * 3);
      raw.dispose();
      return split;
    }),
    [footprints],
  );
  useEffect(() => () => {
    for (const part of cachedPlainGeoms) {
      part.roofs.dispose();
      part.walls.dispose();
    }
  }, [cachedPlainGeoms]);

  /*
   * Every footprint gets exactly one treatment.
   *
   * A building mostly inside the boundary is not a conflict, it is the thing
   * being replaced: you cannot redevelop a plot without removing what stands
   * on it. Those are drawn as a ground outline, so what is there now stays
   * legible without competing with what is proposed. A building only clipped
   * by the boundary is a genuine conflict, because the study is taking part of
   * someone else's land.
   */
  const { buildingRoofs, buildingWalls, conflicting, conflictMarks, conflictFill, replacedOutline } = useMemo(() => {
    const roofParts: THREE.BufferGeometry[] = [];
    const wallParts: THREE.BufferGeometry[] = [];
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
    const plotBounds = ringBounds(plot);
    for (let fpIndex = 0; fpIndex < footprints.length; fpIndex += 1) {
      const footprint = footprints[fpIndex]!;
      const cached = cachedPlainGeoms[fpIndex]!;
      if (!plotBounds || !boundsOverlap(footprint.bounds, plotBounds)) {
        if (cached.roofs.getAttribute('position')?.count) roofParts.push(cached.roofs);
        if (cached.walls.getAttribute('position')?.count) wallParts.push(cached.walls);
        continue;
      }
      let clippedPolygons: Polygon2[] | null = null;
      const treatment = classifyFootprint(
        footprint, plot, polygonsOverlap,
        rings => polygonsArea(rings as never),
        (outer, ring) => {
          clippedPolygons = intersectPolygons([{ outer: outer as Point2[], holes: [] }], [{ outer: ring as Point2[], holes: [] }]);
          return Math.abs(polygonsArea(clippedPolygons));
        },
      );
      if (treatment === 'plain') {
        if (cached.roofs.getAttribute('position')?.count) roofParts.push(cached.roofs);
        if (cached.walls.getAttribute('position')?.count) wallParts.push(cached.walls);
        continue;
      }
      if (treatment === 'conflicting') {
        slabParts.push(extrude(footprint, CONFLICT_SLAB_M));
        for (let index = 0; index < footprint.outer.length; index += 1) {
          const a = footprint.outer[index]!;
          const b = footprint.outer[(index + 1) % footprint.outer.length]!;
          const edgeLength = Math.hypot(b.x - a.x, b.y - a.y);
          if (edgeLength < 1e-6) continue;
          const nx = -(b.y - a.y) / edgeLength * 0.12;
          const ny = (b.x - a.x) / edgeLength * 0.12;
          dashPositions.push(a.x, 0.18, -a.y, b.x, 0.18, -b.y);
          dashPositions.push(a.x + nx, 0.2, -a.y - ny, b.x + nx, 0.2, -b.y - ny);
        }
        const clipped = clippedPolygons ?? intersectPolygons(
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
    const mergedRoofs = roofParts.length
      ? mergeGeometries(roofParts) ?? new THREE.BufferGeometry()
      : new THREE.BufferGeometry();
    const mergedWalls = wallParts.length
      ? mergeGeometries(wallParts) ?? new THREE.BufferGeometry()
      : new THREE.BufferGeometry();
    return {
      buildingRoofs: mergedRoofs,
      buildingWalls: mergedWalls,
      conflicting: mergeAndDispose(slabParts),
      conflictMarks: marks,
      conflictFill: mergeAndDispose(fillParts),
      replacedOutline: outline,
    };
  }, [footprints, cachedPlainGeoms, plot]);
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
  useEffect(() => () => buildingRoofs.dispose(), [buildingRoofs]);
  useEffect(() => () => buildingWalls.dispose(), [buildingWalls]);
  useEffect(() => () => conflicting.dispose(), [conflicting]);
  useEffect(() => () => conflictMarks.dispose(), [conflictMarks]);
  useEffect(() => () => conflictFill.dispose(), [conflictFill]);
  useEffect(() => () => replacedOutline.dispose(), [replacedOutline]);
  useEffect(() => () => roads.dispose(), [roads]);
  const conflictPattern = useMemo(() => buildConflictPattern(), []);
  useEffect(() => () => conflictPattern.dispose(), [conflictPattern]);
  const cityWindows = useMemo(() => buildCityWindowTextures(), []);
  useEffect(() => () => { cityWindows.map.dispose(); cityWindows.emissiveMap.dispose(); }, [cityWindows]);
  return <>
    {/*
      Context buildings render in two opaque depth-writing meshes: windowless
      matte roofs and metre-aligned architectural window facades with warm
      interior glow in dusk Orbit and crisp daylight glazing in Street mode.
    */}
    <mesh geometry={buildingRoofs} renderOrder={0} castShadow receiveShadow>
      <meshStandardMaterial color="#b4bec4" roughness={0.92} metalness={0.04} vertexColors />
    </mesh>
    <mesh geometry={buildingWalls} renderOrder={0} castShadow receiveShadow>
      <meshStandardMaterial
        color="#c6d0d6"
        map={cityWindows.map}
        emissive="#ffcf80"
        emissiveMap={cityWindows.emissiveMap}
        emissiveIntensity={mode === 'street' ? 0.2 : 0.85}
        roughness={0.62}
        metalness={0.14}
        vertexColors
      />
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
    <mesh geometry={roads} renderOrder={0}><meshBasicMaterial color={mode === 'street' ? '#3d4c53' : '#26363d'} side={THREE.DoubleSide} /></mesh>
  </>;
}

const emptyPlates: FloorPlate[] = [];
function Massing({ plates, floorHeightM, mode }: { plates: readonly FloorPlate[]; floorHeightM: number; mode: '3d' | 'street' }) {
  const geometry = useMemo(() => buildMassingGeometry(plates), [plates]);
  useEffect(() => () => {
    geometry.solid.dispose();
    geometry.roofs.dispose();
    geometry.walls.dispose();
    geometry.edges.dispose();
  }, [geometry]);
  const proposalFacade = useMemo(() => buildProposalWindowTextures(floorHeightM), [floorHeightM]);
  useEffect(() => () => { proposalFacade.map.dispose(); proposalFacade.emissiveMap.dispose(); }, [proposalFacade]);
  return <>
    {/*
      Stacked floor plates meet at coincident faces. polygonOffset pushes the
      solid behind its own outlines so neither the plate joins nor the edges
      z-fight into a moire stripe. Clean luminous roofs plus glazed curtain
      walls keep the proposed concept unmistakable against the lit Silom skyline.
    */}
    <mesh geometry={geometry.roofs} renderOrder={1} castShadow receiveShadow>
      <meshStandardMaterial
        color="#d8f2be" roughness={0.62} metalness={0.05} vertexColors
        emissive="#6a944e" emissiveIntensity={mode === 'street' ? 0.16 : 0.26}
        polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1}
      />
    </mesh>
    <mesh geometry={geometry.walls} renderOrder={1} castShadow receiveShadow>
      <meshStandardMaterial
        color="#d4f0ba" roughness={0.42} metalness={0.18} vertexColors
        map={proposalFacade.map}
        emissive="#b9e398"
        emissiveMap={proposalFacade.emissiveMap}
        emissiveIntensity={mode === 'street' ? 0.24 : 0.45}
        polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1}
      />
    </mesh>
    <lineSegments geometry={geometry.edges} renderOrder={2}>
      <lineBasicMaterial color="#678257" transparent opacity={0.55} depthWrite={false} />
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
        color="#9ccae0" transparent opacity={0.18} roughness={0.3} metalness={0.15}
        emissive="#72adc8" emissiveIntensity={0.38}
        depthWrite={false} side={THREE.DoubleSide}
        polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1}
      />
    </mesh>
    <lineSegments geometry={outline.loops} renderOrder={4}>
      <lineBasicMaterial color="#aee0f7" transparent opacity={0.68} depthWrite={false} />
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
 * A one-pixel line laid on the ground plane z-fights with it and breaks into a
 * dashed trail that reads as a stray mark across empty space. The frontage is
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
    const restored = () => {
      onLost(false);
      /*
       * A restored context comes back with its GPU-side state gone, and this
       * scene renders on demand with a shadow map that is only refreshed when
       * the study changes. The map stayed cleared after a restore, so every
       * surface rendered unlit by the sun: the scene read as permanently
       * darkened until the massing changed. Marking the map dirty makes the
       * next frame rebuild it from the current lights.
       */
      gl.shadowMap.needsUpdate = true;
      invalidate();
    };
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
const ORBIT_FOV = 40;
const ORBIT_NEAR = 1;
const STREET_FOV = 72;
const STREET_NEAR = 0.2;
const MIN_PITCH_RAD = -0.25;
const MAX_PITCH_RAD = 0.95;
const PITCH_STEP_RAD = Math.PI / 24;

function clampPitch(value: number): number {
  return Math.max(MIN_PITCH_RAD, Math.min(MAX_PITCH_RAD, value));
}

function StreetCamera({ point, yaw, pitch, centre }: { point: Point2; yaw: number; pitch: number; centre: Point2 }) {
  const { camera, invalidate } = useThree();
  useEffect(() => {
    const cosPitch = Math.cos(pitch);
    camera.position.set(point.x - centre.x, EYE_HEIGHT_M, -point.y + centre.y);
    camera.lookAt(
      camera.position.x + Math.cos(yaw) * cosPitch * 25,
      EYE_HEIGHT_M + Math.sin(pitch) * 25,
      camera.position.z - Math.sin(yaw) * cosPitch * 25,
    );
    if (camera instanceof THREE.PerspectiveCamera) {
      // A 1 m near plane clips the pavement you are standing on.
      camera.near = STREET_NEAR;
      camera.fov = STREET_FOV;
      camera.updateProjectionMatrix();
    }
    invalidate();
  }, [camera, invalidate, point.x, point.y, yaw, pitch, centre.x, centre.y]);
  return null;
}

function CameraControls({ reset, pose }: { reset: number; pose?: RefObject<OrbitPose | null> }) {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  /*
   * The controls instance is kept separately because a ref is detached before
   * a passive effect cleanup runs, so reading controls.current there would
   * find null and silently lose the reader's orbit.
   */
  const instance = useRef<ComponentRef<typeof OrbitControls> | null>(null);
  const { camera, invalidate } = useThree();
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const firstRun = useRef(true);
  const appliedReset = useRef(reset);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    /*
     * The reader's orbit is theirs. Leaving 3D for Street or Plan unmounted
     * this control and the next mount snapped the camera back to the opening
     * view, so a reader who had framed their site lost the frame every time
     * they checked the plan. The pose is kept in a ref that outlives the
     * control, and only an explicit camera reset discards it.
     */
    const resetChanged = !firstRun.current && appliedReset.current !== reset;
    firstRun.current = false;
    appliedReset.current = reset;
    instance.current = controls.current;
    if (resetChanged && pose) pose.current = null;
    const saved = resetChanged ? null : pose?.current ?? null;
    if (saved && controls.current) {
      camera.position.set(saved.position[0], saved.position[1], saved.position[2]);
      controls.current.target.set(saved.target[0], saved.target[1], saved.target[2]);
    } else {
      camera.position.set(170, 155, 195);
      controls.current?.target.set(0, 15, 0);
    }
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = ORBIT_FOV;
      camera.near = ORBIT_NEAR;
      camera.updateProjectionMatrix();
    }
    controls.current?.update();
    invalidate();
  }, [reset, camera, invalidate, pose]);
  useEffect(() => () => {
    const current = instance.current;
    if (!pose || !current) return;
    pose.current = {
      position: [camera.position.x, camera.position.y, camera.position.z],
      target: [current.target.x, current.target.y, current.target.z],
    };
  }, [camera, pose]);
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

/** A camera pose that outlives the scene, so 3D -> Street -> 3D keeps the frame. */
export interface OrbitPose {
  position: [number, number, number];
  target: [number, number, number];
}

export interface SceneViewProps {
  context: SiteContext; scenario: Scenario; assessment: Assessment | null; scheme: Scheme | undefined;
  showEnvelope: boolean; showContext: boolean; cameraReset: number; onPlan: () => void;
  mode?: '3d' | 'street';
  /** Reports the walker so the minimap can show where the view is standing. */
  onWalk?: (walk: WalkerPose | null) => void;
  /** Kept above the canvas so a remount can restore the reader's orbit. */
  orbitPose?: RefObject<OrbitPose | null>;
  /** Reports the WebGL boundary fallback so 3D-only controls can stand down. */
  onFallback?: (failed: boolean) => void;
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

function insideFootprint(point: Point2, footprint: Footprint): boolean {
  const b = footprint.bounds;
  if (point.x < b.minX || point.x > b.maxX || point.y < b.minY || point.y > b.maxY) return false;
  if (!pointInRing(point, footprint.outer)) return false;
  return !footprint.holes.some(hole => pointInRing(point, hole));
}

function insideGroundMassing(point: Point2, groundPlate: FloorPlate | undefined): boolean {
  if (!groundPlate) return false;
  return groundPlate.polygons.some(
    polygon => pointInRing(point, polygon.outer) && !polygon.holes.some(hole => pointInRing(point, hole)),
  );
}

export function SceneView({ context, scenario, assessment, scheme, showEnvelope, showContext, cameraReset, onPlan, mode = '3d', onWalk, orbitPose }: SceneViewProps) {
  const inputPlot = useMemo(() => scenario.plot.map(p => project(p, scenario.origin)), [scenario.plot, scenario.origin]);
  const plot = assessment?.plot.outer.length ? assessment.plot.outer : inputPlot;
  const center = useMemo(() => ringCentroid(plot), [plot]);
  const footprints = useMemo(() => projectFootprints(context, scenario.origin), [context, scenario.origin]);
  const footprintGrid = useMemo(() => {
    const grid = new SpatialGrid<Footprint>(40);
    for (const footprint of footprints) grid.insert(footprint.bounds, footprint);
    return grid;
  }, [footprints]);
  const plotBounds = useMemo(() => ringBounds(plot), [plot]);
  const groundPlate = scheme?.floors[0];
  const isBlockedRef = useRef<(point: Point2) => boolean>(() => false);
  isBlockedRef.current = (point: Point2) => {
    if (insideGroundMassing(point, groundPlate)) return true;
    const nearby = footprintGrid.queryPoint(point);
    return nearby.some(footprint => {
      // Replaced/conflicting footprints overlapping the study plot are rendered
      // as flat ground outlines/slabs, not extruded walls.
      if (plotBounds && boundsOverlap(footprint.bounds, plotBounds) && polygonsOverlap(footprint.outer, plot)) {
        return false;
      }
      return insideFootprint(point, footprint);
    });
  };
  const [contextLost, setContextLost] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);

  // The walkable network is derived only when street mode is on, so orbiting
  // never pays to build it.
  const graph = useMemo(
    () => (mode === 'street' ? buildStreetGraph(context, scenario.origin) : null),
    [mode, context, scenario.origin],
  );
  const [walk, setWalk] = useState<{ position: StreetPosition; yaw: number; pitch: number } | null>(null);
  useEffect(() => {
    if (!graph) { setWalk(null); return; }
    const start = startPosition(graph, center);
    if (!start) { setWalk(null); return; }
    let position = start;
    const stand = positionPoint(graph, position);
    let away = Math.atan2(stand.y - center.y, stand.x - center.x);
    const plotRadiusM = plot.length
      ? Math.max(...plot.map(p => Math.hypot(p.x - center.x, p.y - center.y)))
      : 0;
    const standOffM = plotRadiusM + VIEWING_DISTANCE_M;
    for (let retreat = 0; retreat < 24; retreat += 1) {
      const here = positionPoint(graph, position);
      if (Math.hypot(here.x - center.x, here.y - center.y) >= standOffM) break;
      const next = advance(graph, position, 10, away);
      const nextPt = positionPoint(graph, next);
      // If retreat hits a dead-end service alley, pivot onto an open direction
      // so the walker spawns on a walkable street instead of trapped at a stub.
      if (Math.hypot(nextPt.x - here.x, nextPt.y - here.y) < 0.5) {
        away += Math.PI;
        position = advance(graph, position, 10, away);
      } else {
        position = next;
      }
    }
    for (let clear = 0; clear < 12; clear += 1) {
      const here = positionPoint(graph, position);
      if (!isBlockedRef.current(here)) break;
      const next = advance(graph, position, STEP_M, away);
      const nextPt = positionPoint(graph, next);
      if (Math.hypot(nextPt.x - here.x, nextPt.y - here.y) < 0.5) away += Math.PI;
      position = advance(graph, position, STEP_M, away);
    }
    // Never park the initial spawn pinned at a dead-end tip; walk back out of
    // the stub onto the connecting through-street so traversal starts open.
    if (position.t >= 0.99 && (graph.adjacency[position.to]?.length ?? 0) <= 1) {
      const backHeading = positionHeading(graph, { from: position.to, to: position.from, t: 0 });
      position = advance(graph, position, VIEWING_DISTANCE_M, backHeading);
    } else if (position.t <= 0.01 && (graph.adjacency[position.from]?.length ?? 0) <= 1) {
      const forwardHeading = positionHeading(graph, position);
      position = advance(graph, position, VIEWING_DISTANCE_M, forwardHeading);
    }
    const viewpoint = positionPoint(graph, position);
    const toStudy = Math.atan2(center.y - viewpoint.y, center.x - viewpoint.x);
    const yaw = Math.hypot(center.x - viewpoint.x, center.y - viewpoint.y) > 1
      ? toStudy
      : positionHeading(graph, position);
    setWalk({ position, yaw, pitch: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, cameraReset]);
  useEffect(() => {
    if (!graph) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (!['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd', 'q', 'e'].includes(key)) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        if (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName)) return;
        if (target.closest('.inputs-pane, .audit-pane, .mini-map.is-expanded')) return;
      }
      event.preventDefault();
      const step = event.shiftKey ? STRIDE_M : STEP_M;
      setWalk(current => {
        if (!current) return current;
        if (key === 'arrowup' || key === 'w') {
          return { ...current, position: advanceAvoiding(graph, current.position, step, current.yaw, isBlockedRef.current) };
        }
        if (key === 'arrowdown' || key === 's') {
          return { ...current, position: advanceAvoiding(graph, current.position, -step, current.yaw, isBlockedRef.current) };
        }
        if (key === 'e' || key === 'q') {
          const delta = key === 'e' ? PITCH_STEP_RAD : -PITCH_STEP_RAD;
          return { ...current, pitch: clampPitch(current.pitch + delta) };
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
      ? { position: unproject(walkPoint, scenario.origin), yaw: walk.yaw, street: walkStreet }
      : null);
  }, [onWalk, walkPoint?.x, walkPoint?.y, walk?.yaw, walkStreet, scenario.origin]);
  /*
   * Horizontal drag turns the view; the walk stays locked to the street
   * network, which is what keeps the camera aligned with the model.
   */
  /*
   * Street takes focus when it opens, so its arrow keys walk and turn. With a
   * slider focused they would change Target storeys instead while the HUD says
   * they walk.
   */
  const surfaceRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (mode !== 'street') return;
    surfaceRef.current?.focus({ preventScroll: true });
  }, [mode]);
  /*
   * A two-finger trackpad slide reaches the page as wheel events. The vertical
   * slide advances along the street and the horizontal slide turns, both with
   * no click at all, which is the "hover" the trackpad gives. Pinch gestures
   * arrive with ctrl held and are left to the browser, because eye-level
   * walking has no zoom to give them.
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
        ...current,
        position: metres ? advanceAvoiding(graph, current.position, metres, current.yaw, isBlockedRef.current) : current.position,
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
    pointerId: number; x: number; y: number; yaw: number; pitch: number;
    mode: 'undecided' | 'turning' | 'walking';
    timer: number; frame: number; last: number;
  } | null>(null);

  const endGesture = () => {
    const current = gesture.current;
    if (!current) return;
    window.clearTimeout(current.timer);
    cancelAnimationFrame(current.frame);
    gesture.current = null;
  };
  useEffect(() => {
    window.addEventListener('blur', endGesture);
    return () => {
      window.removeEventListener('blur', endGesture);
      endGesture();
    };
  }, [mode]);

  const streetDrag = mode === 'street' && walk && graph ? {
    onPointerDown: (event: ReactPointerEvent) => {
      if (event.button !== 0 || gesture.current !== null) return;
      surfaceRef.current?.focus({ preventScroll: true });
      endGesture();
      const step = (now: number) => {
        const state = gesture.current;
        if (!state || state.mode !== 'walking') return;
        const seconds = Math.min(0.1, (now - state.last) / 1000);
        state.last = now;
        setWalk(current => (current ? {
          ...current,
          position: advanceAvoiding(graph, current.position, HOLD_SPEED_M_PER_S * seconds, current.yaw, isBlockedRef.current),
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
      gesture.current = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        yaw: walk.yaw,
        pitch: walk.pitch,
        mode: 'undecided',
        timer,
        frame: 0,
        last: 0,
      };
      (event.target as Element).setPointerCapture?.(event.pointerId);
    },
    onPointerMove: (event: ReactPointerEvent) => {
      const state = gesture.current;
      if (!state || event.pointerId !== state.pointerId) return;
      const travelledX = event.clientX - state.x;
      const travelledY = event.clientY - state.y;
      if (state.mode === 'undecided') {
        if (Math.hypot(travelledX, travelledY) < HOLD_SLOP_PX) return;
        state.mode = 'turning';
        window.clearTimeout(state.timer);
      }
      if (state.mode !== 'turning') return;
      const yaw = state.yaw - travelledX * DRAG_RAD_PER_PX;
      const pitch = clampPitch(state.pitch + travelledY * DRAG_RAD_PER_PX * 0.75);
      setWalk(current => (current ? { ...current, yaw, pitch } : current));
    },
    onPointerUp: (event: ReactPointerEvent) => {
      if (gesture.current && event.pointerId !== gesture.current.pointerId) return;
      endGesture();
      (event.target as Element).releasePointerCapture?.(event.pointerId);
    },
    onPointerCancel: (event: ReactPointerEvent) => {
      if (gesture.current && event.pointerId !== gesture.current.pointerId) return;
      endGesture();
    },
    onLostPointerCapture: () => endGesture(),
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
        A sky gives the street a horizon to stand against, and the fog is
        matched to it so distance fades into sky rather than into nothing.
      */}
      {/*
        Keyed on the mode. Changing only the args of an attached object leaves
        the already-attached instance in place, so switching to Street kept the
        dark orbit background: the sky dome covered it ahead and the rest of
        the view ended in black.
      */}
      <color key={`bg-${mode}`} attach="background" args={[mode === 'street' ? '#9fb6c4' : '#0f1920']} />
      <fog key={`fog-${mode}`} attach="fog" args={mode === 'street' ? ['#9fb6c4', 120, 900] : ['#122029', 420, 1280]} />
      {/*
        Sky sits at 450,000 units by default, far beyond the 3,000-unit far
        plane, so the dome was clipped away at most headings and the street
        ended in a black void. Keep it inside the frustum.
      */}
      {mode === 'street' && (
        <Sky
          distance={1800}
          sunPosition={[100, 140, 80]}
          turbidity={2}
          rayleigh={0.65}
          mieCoefficient={0.003}
          mieDirectionalG={0.75}
        />
      )}
      <ambientLight intensity={mode === 'street' ? 0.9 : 0.95} />
      <hemisphereLight
        key={`hemi-${mode}`}
        args={mode === 'street' ? ['#cfe2ee', '#79838a', 2.4] : ['#5d8499', '#162228', 1.25]}
      />
      {mode !== 'street' && <directionalLight position={[-140, 110, -160]} intensity={0.75} color="#7eb2cf" />}
      <StudyLight plot={plot} plates={scheme?.floors ?? emptyPlates} center={center} intensity={mode === 'street' ? 2.2 : 2.8} />
      <group position={[-center.x, 0, center.y]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center.x, -0.05, -center.y]} receiveShadow>
          {/* Calibrated pavement under daylight sky or twilight studio atmosphere. */}
          <planeGeometry args={[1800, 1800]} /><meshStandardMaterial color={mode === 'street' ? "#4d5960" : "#152228"} roughness={0.98} />
        </mesh>
        <LandUseGround context={context} origin={scenario.origin} mode={mode} />
        {showContext && <ContextMesh footprints={footprints} context={context} origin={scenario.origin} plot={plot} mode={mode} />}
        <FacingRoad road={scenario.road} origin={scenario.origin} />
        <SiteMarker plot={plot} center={center} />
        <Boundary points={plot} valid={assessment?.findings.some(finding => finding.id === 'plot-validity' && finding.status === 'pass') ?? false} />
        <Massing plates={scheme?.floors ?? emptyPlates} floorHeightM={scenario.program.floorHeightM} mode={mode} />
        {showEnvelope && <Envelope plates={assessment?.envelope ?? emptyPlates} />}
      </group>
      {mode === 'street' && walkPoint
        ? <StreetCamera point={walkPoint} yaw={walk!.yaw} pitch={walk!.pitch} centre={center} />
        : <CameraControls reset={cameraReset} pose={orbitPose} />}
    </Canvas>
    <p className="sr-only">Silom massing preview.{mode === 'street' && walkStreet ? ` Standing on ${walkStreet} at eye height.` : ''} {scheme ? `${scheme.metrics.floors} floors, ${scheme.metrics.heightM.toFixed(1)} metres high.` : 'No candidate displayed.'} Exact areas and evidence are in Assessment. Edit the study in Plan.</p>
    {contextLost && <div className="scene-fallback scene-loss" role="status">
      <strong>3D rendering was interrupted.</strong><p>Your study is still available. You can continue in Plan or restart 3D.</p>
      <button className="small-button primary" onClick={onPlan}>Use plan view</button>
      <button className="text-button" onClick={() => { setContextLost(false); setReady(false); setAttempt(value => value + 1); }}>Restart 3D</button>
    </div>}
  </div>;
}
