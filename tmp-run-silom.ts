import { referenceRules, siteContext } from '@sitelens/data';
import type { Scenario } from '@sitelens/domain';
import { evaluateScenario } from './packages/engine/src/evaluate';
import { makeRoadFrame, roadSetbackFromCentrelineM } from './packages/engine/src/road';
import { project } from './packages/engine/src/projection';
import { polygonArea, normalizePolygon } from './packages/engine/src/geometry';

const preset = siteContext.presets[0]!;
const scenario: Scenario = {
  schemaVersion: 1,
  id: preset.id,
  siteId: siteContext.id,
  origin: siteContext.origin,
  plot: preset.ring,
  plotEvidence: 'assumed',
  zoneEvidence: 'unknown',
  road: preset.road,
  program: { use: 'condominium', floorHeightM: 3.2, targetFloors: 7, coverageRatio: 0.6 },
  rules: referenceRules,
};

const a = evaluateScenario(scenario);
console.log('=== PLOT ===');
console.log('pad:', preset.id, 'origin:', JSON.stringify(siteContext.origin));
const local = preset.ring.map(p => project(p, siteContext.origin));
console.log('local metres:', JSON.stringify(local));
const norm = normalizePolygon({outer: local, holes: []});
console.log('normalized outer:', JSON.stringify(norm.outer));
console.log('plotAreaM2 =', a.plotAreaM2);
console.log('buildable parts:', a.buildable.length, 'area:', a.buildable.reduce((s,p)=>s+polygonArea(p),0));
console.log('buildable polys:', JSON.stringify(a.buildable.map(p=>p.outer)));
console.log('=== ROAD ===');
const rf = makeRoadFrame(scenario.road.a, scenario.road.b, scenario.road.widthM, norm, scenario.origin);
console.log('road frame ok:', rf.ok);
if (rf.ok) {
  console.log('a:', rf.frame.a, 'b:', rf.frame.b, 'len:', rf.frame.lengthM);
  console.log('dir:', rf.frame.direction, 'interiorNormal:', rf.frame.interiorNormal);
  console.log('widthM:', rf.frame.widthM, 'setbackFromCentreline:', rf.frame.setbackFromCentrelineM);
  console.log('opposite boundary pt:', rf.frame.a.x - rf.frame.interiorNormal.x*(rf.frame.widthM/2), rf.frame.a.y - rf.frame.interiorNormal.y*(rf.frame.widthM/2));
  console.log('plot vertex signed distances:', norm.outer.map(p=>rf.frame.signedInteriorDistance(p)));
}
console.log('roadSetbackFromCentrelineM(10.5) =', roadSetbackFromCentrelineM(10.5));
console.log('=== METRICS ===');
console.log('maxGfaM2:', a.maxGfaM2);
console.log('envelope plates:', a.envelope.length, 'envelope gfa:', a.envelope.reduce((s,p)=>s+p.areaM2,0));
console.log('schemes:', a.schemes.length, 'verdict:', a.verdict);
for (const s of a.schemes) {
  console.log('--- scheme', s.id, s.name);
  console.log('metrics:', JSON.stringify(s.metrics, null, 1));
  console.log('plates:');
  for (const f of s.floors) console.log('  level', f.level, 'elev', f.elevationM, 'top', f.elevationM+f.heightM, 'h', f.heightM, 'area', f.areaM2);
  console.log('findings:', s.findings.map(f=>`${f.id}=${f.status}(${f.measured}/${f.limit})`).join(' '));
}
console.log('=== ENVELOPE PLATES ===');
for (const f of a.envelope) console.log('  level', f.level, 'elev', f.elevationM, 'area', f.areaM2);
console.log('=== TOP FINDINGS ===');
for (const f of a.findings) console.log(f.id, f.status, f.measured, f.limit, f.unit);
console.log('=== WARNINGS ===');
for (const w of a.warnings) console.log('-', w);
