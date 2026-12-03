import { siteContext } from '@sitelens/data';
import { project } from './packages/engine/src/projection';
import { normalizePolygon, offsetPolygonInward, clipPolygonsByHalfPlane, polygonsArea } from './packages/engine/src/geometry';
import { makeRoadFrame } from './packages/engine/src/road';
const preset = siteContext.presets[0]!;
const norm = normalizePolygon({ outer: preset.ring.map(p => project(p, siteContext.origin)), holes: [] });
const rf = makeRoadFrame(preset.road.a, preset.road.b, preset.road.widthM, norm, siteContext.origin);
if (!rf.ok) throw new Error('x');
const road = rf.frame;
const clip = (polys: any[]) => clipPolygonsByHalfPlane(polys, { point: road.a, normal: road.interiorNormal, minDistanceM: road.setbackFromCentrelineM });
const base = clip(offsetPolygonInward([norm], 3));
console.log('base area', polygonsArea(base));
const fpAt = (inset: number) => polygonsArea(clip(offsetPolygonInward(base, inset)));
// solve inset that yields the engine's reported footprints
const targets = { broad: 1619.8224680000003, slender: 1444.1216089999994 };
for (const [name, target] of Object.entries(targets)) {
  let lo = 0, hi = 30;
  for (let i=0;i<80;i++){ const mid=(lo+hi)/2; if (fpAt(mid) > target) lo=mid; else hi=mid; }
  const mid=(lo+hi)/2;
  console.log(name, 'inset ~', mid, 'area', fpAt(mid), 'target', target, 'total inset from plot edge ~', 3+mid);
  for (const d of [Math.round(mid*1000)/1000, Math.ceil(mid*1000)/1000]) console.log('   inset', d, 'area', fpAt(d).toFixed(6), 'coverage', (fpAt(d)/2699.9048898660867).toFixed(6));
}
console.log('exact 2.78 ->', fpAt(2.78).toFixed(6));
console.log('exact 3.861 ->', fpAt(3.861).toFixed(6));
