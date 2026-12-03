import { siteContext } from '@sitelens/data';
import { project } from './packages/engine/src/projection';
import { normalizePolygon, offsetPolygonInward, clipPolygonsByHalfPlane, polygonsArea } from './packages/engine/src/geometry';
import { makeRoadFrame } from './packages/engine/src/road';
const preset = siteContext.presets[0]!;
const norm = normalizePolygon({ outer: preset.ring.map(p => project(p, siteContext.origin)), holes: [] });
const rf = makeRoadFrame(preset.road.a, preset.road.b, preset.road.widthM, norm, siteContext.origin);
if (!rf.ok) throw new Error('x');
const road = rf.frame;
const n = road.interiorNormal;
const opp = { x: road.a.x - n.x*(road.widthM/2), y: road.a.y - n.y*(road.widthM/2) };
const dOpp = (p: any) => (p.x-opp.x)*n.x + (p.y-opp.y)*n.y;
const lowBase = clipPolygonsByHalfPlane(offsetPolygonInward([norm], 3), { point: road.a, normal: n, minDistanceM: road.setbackFromCentrelineM });
const highBase = clipPolygonsByHalfPlane(offsetPolygonInward([norm], 6), { point: road.a, normal: n, minDistanceM: 11.25 });
for (const [label, base] of [['LOW (inset 3)', lowBase], ['HIGH (inset 6)', highBase]] as const) {
  console.log(`\n${label} area ${polygonsArea(base).toFixed(6)} verts ${base[0]!.outer.map(p=>`(${p.x.toFixed(3)},${p.y.toFixed(3)})`).join(' ')}`);
  console.log('  vertex dist from opposite boundary:', base[0]!.outer.map(p=>dOpp(p).toFixed(4)).join(' '));
  console.log('  min:', Math.min(...base[0]!.outer.map(dOpp)).toFixed(4), '=> allowed top', (2*Math.min(...base[0]!.outer.map(dOpp))).toFixed(4));
  for (let L = 1; L <= 16; L++) {
    const need = L*3.2/2;
    const clipped = clipPolygonsByHalfPlane(base, { point: opp, normal: n, minDistanceM: need });
    const area = polygonsArea(clipped);
    if (area !== polygonsArea(base) || L <= 2) console.log(`  L${L} top=${(L*3.2).toFixed(1)} need>=${need.toFixed(3)} area=${area.toFixed(3)} verts=${clipped[0]?.outer.length ?? 0}`);
  }
}
// level 13 high base detail
const L=13, need = L*3.2/2;
const cl = clipPolygonsByHalfPlane(highBase, { point: opp, normal: n, minDistanceM: need });
console.log('\nL13 high base clipped verts:', cl[0]!.outer.map(p=>`(${p.x.toFixed(4)},${p.y.toFixed(4)})`).join(' '));
console.log('L13 distances:', cl[0]!.outer.map(p=>dOpp(p).toFixed(4)).join(' '));
console.log('L13 area:', polygonsArea(cl).toFixed(4));
// chord length: edges whose both ends are at exactly need
const ring = cl[0]!.outer;
for (let i=0;i<ring.length;i++){const a=ring[i]!,b=ring[(i+1)%ring.length]!;const la=dOpp(a),lb=dOpp(b);if(Math.abs(la-need)<1e-6&&Math.abs(lb-need)<1e-6)console.log('  cut edge length', Math.hypot(b.x-a.x,b.y-a.y).toFixed(4));}
