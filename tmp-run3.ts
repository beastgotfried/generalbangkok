import { referenceRules, siteContext } from '@sitelens/data';
import type { Scenario } from '@sitelens/domain';
import { evaluateScenario } from './packages/engine/src/evaluate';
import { project } from './packages/engine/src/projection';
import { normalizePolygon, offsetPolygonInward, clipPolygonsByHalfPlane, polygonsArea } from './packages/engine/src/geometry';
import { makeRoadFrame } from './packages/engine/src/road';

const preset = siteContext.presets[0]!;
function sc(tf: number): Scenario {
  return { schemaVersion: 1, id: preset.id, siteId: siteContext.id, origin: siteContext.origin,
    plot: preset.ring, plotEvidence: 'assumed', zoneEvidence: 'unknown', road: preset.road,
    program: { use: 'condominium', floorHeightM: 3.2, targetFloors: tf, coverageRatio: 0.6 },
    rules: referenceRules };
}
for (const tf of [8, 10, 20]) {
  const a = evaluateScenario(sc(tf));
  console.log(`\n##### tf=${tf} envPlates=${a.envelope.length} envArea0=${a.envelope[0]?.areaM2.toFixed(2)}`);
  console.log(a.warnings.filter(w=>/high-rise|High-rise|only|maxGfa|envelope/i.test(w)).join('\n'));
  console.log('findings:', a.findings.filter(f=>/high-rise|candidate/.test(f.id)).map(f=>`${f.id}:${f.status}:${f.measured}:${f.limit}`).join(' | '));
  console.log('schemes:', a.schemes.map(s=>`${s.name} f=${s.metrics.floors} fp=${s.metrics.footprintAreaM2.toFixed(2)} gfa=${s.metrics.grossFloorAreaM2.toFixed(2)}`).join(' ; '));
}
const norm = normalizePolygon({ outer: preset.ring.map(p => project(p, siteContext.origin)), holes: [] });
const rf = makeRoadFrame(preset.road.a, preset.road.b, preset.road.widthM, norm, siteContext.origin);
if (rf.ok) {
  const ins6 = offsetPolygonInward([norm], 6);
  console.log('\ninset 6 area:', polygonsArea(ins6), 'parts', ins6.length);
  const clipped = clipPolygonsByHalfPlane(ins6, { point: rf.frame.a, normal: rf.frame.interiorNormal, minDistanceM: Math.max(6.3, 11.25) });
  console.log('highBase area:', polygonsArea(clipped), 'parts', clipped.length, JSON.stringify(clipped.map(p=>p.outer.length)));
  const ins3 = offsetPolygonInward([norm], 3);
  console.log('inset 3 area:', polygonsArea(ins3));
}
