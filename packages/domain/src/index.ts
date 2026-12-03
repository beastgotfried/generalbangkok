/** Storage coordinates are longitude, latitude. Geometry and analysis use local metres. */
export type LonLat = readonly [longitude: number, latitude: number];
export interface Point2 { x: number; y: number }
/** Rings are open (do not repeat their first vertex). Holes have explicit identity. */
export interface Polygon2 { outer: Point2[]; holes: Point2[][] }
export type Evidence = 'verified' | 'assumed' | 'unknown';
/**
 * How a cited text was obtained. A mirror, a scan, or an OCR pass is weaker
 * than a readable official text layer, and a citation must not hide which it is.
 */
export type SourceRetrieval =
  | 'official-text'
  | 'official-scan'
  | 'mirror'
  | 'ocr'
  | 'secondary'
  | 'not-retrieved';
export interface SourceReference {
  id: string;
  title: string;
  url?: string;
  publisher: string;
  license?: string;
  retrievedAt?: string;
  note?: string;
  /** The provision this record supports, such as 'ข้อ 16' or 'section 111'. */
  clause?: string;
  /** Printed page or page range in the cited publication. */
  page?: string;
  /** Official publication reference, such as a Royal Gazette volume and part. */
  publication?: string;
  /** Publication date of the instrument, as an ISO 8601 date. */
  publishedAt?: string;
  retrieval?: SourceRetrieval;
}
export interface Provenance {
  sourceId: string;
  method: 'osm' | 'user-drawn' | 'synthetic' | 'transcribed' | 'official';
  evidence: Evidence;
  note: string;
}
export interface ContextBuilding {
  id: string;
  rings: LonLat[][];
  heightM: number;
  heightEvidence: Evidence;
  name?: string;
  provenance: Provenance;
}
export interface ContextRoad {
  id: string;
  line: LonLat[];
  /** Source highway/access tags, when retained by this dataset revision. */
  highway?: string;
  access?: string;
  /** Cartographic display width. Never evidence of a legal road reserve. */
  widthM: number;
  widthEvidence: Evidence;
  /** Independent legal reserve. OSM extraction always leaves this unknown. */
  reserveWidthM?: number | null;
  reserveEvidence?: Evidence;
  name: string;
  provenance: Provenance;
}
/**
 * Normalized land-use classes. Deliberately coarse: OSM carries dozens of
 * values and a finer scheme would imply precision the source does not have.
 * Land with no mapped land use is absent from the layer, never defaulted.
 */
export type LandUseClass =
  | 'residential'
  | 'commercial'
  | 'retail'
  | 'industrial'
  | 'civic'
  | 'green'
  | 'other';
export interface LandUseArea {
  id: string;
  rings: LonLat[][];
  class: LandUseClass;
  /** The OSM landuse value this was classified from, kept for audit. */
  sourceTag: string;
  name?: string;
  provenance: Provenance;
}
export interface PlotPreset {
  id: string;
  name: string;
  ring: LonLat[];
  road: RoadInput;
  provenance: Provenance;
}
export interface SiteContext {
  id: string;
  name: string;
  district: string;
  origin: LonLat;
  bbox: readonly [west: number, south: number, east: number, north: number];
  buildings: ContextBuilding[];
  roads: ContextRoad[];
  /** Mapped land use. Absence means unmapped, not absence of use. */
  landUse: LandUseArea[];
  presets: PlotPreset[];
  sources: SourceReference[];
  attribution: string;
  dataTimestamp: string;
}
/** a→b is the facing public road centreline, in either direction. Width is the full reserve. */
export interface RoadInput {
  a: LonLat;
  b: LonLat;
  widthM: number;
  evidence: Evidence;
  name: string;
}
export type BuildingUse = 'condominium' | 'office';
export interface Program {
  use: BuildingUse;
  floorHeightM: number;
  targetFloors: number;
  coverageRatio: number;
}
export interface RuleProfile {
  id: string;
  version: string;
  zoneCode: string;
  title: string;
  status: 'reference' | 'verified' | 'draft';
  farMax: number;
  osrMinPercent: number;
  sideSetbackM: number;
  absoluteHeightM: number | null;
  roadHeightSlope: number;
  minimumOpenSpaceRatio: Record<BuildingUse, number>;
  highRise: { thresholdM: number; minimumRoadWidthM: number; setbackM: number };
  sources: SourceReference[];
  scopeNotes: string[];
}
export interface Scenario {
  schemaVersion: 1;
  id: string;
  siteId: string;
  origin: LonLat;
  plot: LonLat[];
  plotEvidence: Evidence;
  zoneEvidence: Evidence;
  road: RoadInput;
  program: Program;
  rules: RuleProfile;
}
export type FindingStatus = 'pass' | 'fail' | 'unknown';
export interface Finding {
  id: string;
  label: string;
  status: FindingStatus;
  measured: number | null;
  limit: number | null;
  unit: 'm' | 'm²' | '%' | 'ratio' | 'count' | 'none';
  relation: 'at-most' | 'at-least' | 'informational';
  explanation: string;
  sourceIds: string[];
}
export interface FloorPlate {
  level: number;
  elevationM: number;
  heightM: number;
  polygons: Polygon2[];
  areaM2: number;
}
export interface SchemeMetrics {
  plotAreaM2: number;
  footprintAreaM2: number;
  grossFloorAreaM2: number;
  openSpaceM2: number;
  far: number;
  osrPercent: number;
  heightM: number;
  floors: number;
}
export interface Scheme {
  id: string;
  name: string;
  description: string;
  floors: FloorPlate[];
  metrics: SchemeMetrics;
  findings: Finding[];
  verdict: 'screening-pass' | 'noncompliant' | 'indeterminate' | 'infeasible';
}
export interface Assessment {
  schemaVersion: 1;
  engineVersion: string;
  inputFingerprint: string;
  plot: Polygon2;
  buildable: Polygon2[];
  envelope: FloorPlate[];
  plotAreaM2: number;
  maxGfaM2: number;
  schemes: Scheme[];
  findings: Finding[];
  warnings: string[];
  verdict: 'screening-pass' | 'noncompliant' | 'indeterminate' | 'infeasible';
}
export type AnalysisRequest = { requestId: number; scenario: Scenario };
export type AnalysisResponse =
  | { requestId: number; ok: true; assessment: Assessment }
  | { requestId: number; ok: false; error: string };
