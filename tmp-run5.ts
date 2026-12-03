import { referenceRules, siteContext } from '@sitelens/data';
import { project } from './packages/engine/src/projection';
import { normalizePolygon, offsetPolygonInward, clipPolygonsByHalfPlane, polygonsArea, polygonArea, ringSignedArea, polygonBounds } from './packages/engine/src/geometry';
import { makeRoadFrame } from './packages/engine/src/road';

const preset = siteContext.presets[0]!;
const norm = normalizePolygon({ outer: preset.ring.map(p => project(p, siteContext.origin)), holes: [] });
const rf = makeRoadFrame(preset.road.a, preset.road.b, preset.road.widthM, norm, siteContext.origin);
if (!rf.ok) throw new Error('no frame');
const road = rf.frame;
console.log('plot shoelace signed area:', ringSignedArea(norm.outer), 'abs:', Math.abs(ringSignedArea(norm.outer)));
const bounds = polygonBounds([norm])!;
console.log('plot bounds:', bounds, 'spans', bounds.maxX-bounds.minX, bounds.maxY-bounds.minY);
console.log('plot edge lengths:', norm.outer.map((p,i)=>{const q=norm.outer[(i+1)%norm.outer.length]!;return Math.hypot(q.x-p.x,q.y-p.y).toFixed(4);}));

for (const d of [3, 5.78, 5.7576, 3+2.78, 6, 8.78]) {
  const o = offsetPolygonInward([norm], d);
  console.log(`inset ${d}: parts=${o.length} area=${polygonsArea(o).toFixed(6)} verts=${o[0]?.outer.length}`);
}
// scheme A exact inset: 3 + 2.78? verify
const base = offsetPolygonInward([norm], 3);
const clipped = clipPolygonsByHalfPlane(base, { point: road.a, normal: road.interiorNormal, minDistanceM: road.setbackFromCentrelineM });
console.log('lowBase area:', polygonsArea(clipped).toFixed(6), 'verts', clipped[0]?.outer.map(p=>`(${p.x.toFixed(3)},${p.y.toFixed(3)})`).join(' '));
const b2 = offsetPolygonInward(norm ? [norm] : [], 5.78);
const clipped2 = clipPolygonsByHalfPlane(b2, { point: road.a, normal: road.interiorNormal, minDistanceM: road.setbackFromCentrelineM });
console.log('offset 5.78 + road clip area:', polygonsArea(clipped2).toFixed(6), 'verts', clipped2[0]?.outer.map(p=>`(${p.x.toFixed(3)},${p.y.toFixed(3)})`).join(' '));
// verify per-vertex distance from opposite boundary for footprint
const opp = { x: road.a.x - road.interiorNormal.x*(road.widthM/2), y: road.a.y - road.interiorNormal.y*(road.widthM/2) };
const fp = clipped2[0]!;
console.log('footprint vertex distances from opposite boundary:', fp.outer.map(p=>((p.x-opp.x)*road.interiorNormal.x + (p.y-opp.y)*road.interiorNormal.y)).map(v=>v.toFixed(4)).join(' '));
console.log('min allowed top elevation = 2*min =', (2*Math.min(...fp.outer.map(p=>((p.x-opp.x)*road.interiorNormal.x + (p.y-opp.y)*road.interiorNormal.y)))).toFixed(4));
// slender: base bounds minDimension and candidate insets
const bb = polygonBounds(base)!;
const minDimension = Math.min(bb.maxX-bb.minX, bb.maxY-bb.minY);
console.log('lowBase bounds:', bb, 'minDimension:', minDimension);
const minimumInset = Math.min(3, Math.max(0.5, minDimension*0.03));
const preferredExtra = Math.min(3, Math.max(1, minDimension*0.02));
console.log('minimumInset:', minimumInset, 'preferredExtra:', preferredExtra, '=> insets tried', minimumInset, minimumInset+preferredExtra, minimumInset+preferredExtra/2, minimumInset+0.5);
for (const ins of [minimumInset, minimumInset+preferredExtra, minimumInset+preferredExtra/2, minimumInset+0.5]) {
  const o = clipPolygonsByHalfPlane(offsetPolygonInward(base, ins), { point: road.a, normal: road.interiorNormal, minDistanceM: road.setbackFromCentrelineM });
  console.log(`  slender inset ${ins.toFixed(4)} total ${(3+ins).toFixed(4)} area=${polygonsArea(o).toFixed(6)} ratio=${(polygonsArea(o)/2699.9048898660867).toFixed(6)} gfa7=${(7*polygonsArea(o)).toFixed(3)}`);
}
