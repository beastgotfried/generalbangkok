import type { LonLat, SourceReference } from '@sitelens/domain';
import amenitiesJson from '../../../data/amenities-bang-rak.json';

/**
 * Neighbourhood amenity points for the Silom study.
 *
 * One bounded OpenStreetMap extract of the mapped things a person checks
 * before buying or building: stations, parks, schools, hospitals, markets.
 * The fixture is read at module load and never fetched at application
 * startup. Run `node scripts/data/refresh-amenities.mjs --refresh` to update
 * it. The layer is a Derivative Database under ODbL 1.0; see data/NOTICE.md.
 *
 * Distances are computed at runtime from the editable plot, never baked in.
 * A category with nothing mapped inside the declared bbox simply has no
 * points; the panel must say so, not invent a figure.
 */
export type AmenityCategory =
  | 'transit'
  | 'bus'
  | 'park'
  | 'school'
  | 'university'
  | 'health'
  | 'market'
  | 'food'
  | 'worship';

export interface AmenityPoint {
  id: string;
  category: AmenityCategory;
  /** `name:en` or `name` from OSM; generated "Unnamed <kind>" when absent. */
  name: string;
  generated: boolean;
  /** The classifying tag value, such as `subway`, `garden`, or `convenience`. */
  kind: string | null;
  /** The OSM tag that decided the category, kept for audit. */
  sourceTag: string;
  /** Storage coordinates are longitude, latitude (EPSG:4326). */
  lonLat: LonLat;
}

export interface AmenitiesLayer {
  contextId: string;
  bbox: readonly [west: number, south: number, east: number, north: number];
  points: AmenityPoint[];
  sources: SourceReference[];
  attribution: string;
  dataTimestamp: string;
}

/** The Silom neighbourhood layer. The web application imports only this. */
export const silomAmenities: AmenitiesLayer = amenitiesJson as unknown as AmenitiesLayer;
