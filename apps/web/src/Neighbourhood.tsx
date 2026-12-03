import { useMemo } from 'react';
import type { LonLat } from '@sitelens/domain';
import { silomAmenities, type AmenitiesLayer, type AmenityCategory, type AmenityPoint } from '@sitelens/data';
import { project } from '@sitelens/engine';
import { number } from './format';

/**
 * The neighbourhood lens: what a person checks before buying or building.
 *
 * Order is what matters most for a home, not the fetch order: the metro first
 * (the product premise), then open air and daily needs, then the rest. The
 * panel computes from the editable plot on every render, so a moved boundary
 * moves the numbers. Distance is a straight line from the study polygon's
 * vertex mean to each mapped point; a routed walk is a different product and
 * this one must not imply it computed one.
 */
export const CATEGORY_ORDER: readonly AmenityCategory[] = [
  'transit',
  'park',
  'school',
  'university',
  'health',
  'market',
  'food',
  'bus',
  'worship',
];

export const CATEGORY_LABEL: Record<AmenityCategory, string> = {
  transit: 'Nearest BTS / MRT station',
  park: 'Parks and green space',
  school: 'Schools',
  university: 'Universities',
  health: 'Hospitals and clinics',
  market: 'Markets',
  food: 'Supermarkets and convenience stores',
  bus: 'Bus stops',
  worship: 'Places of worship',
};

/** Stated on screen: a steady 4.8 km/h, one kilometre in 12.5 minutes. */
export const WALK_PACE_KMH = 4.8;
export const METRES_PER_MINUTE = 80;

/** The exact honest phrasing for a category with nothing mapped in the bbox. */
export const EMPTY_STATE_TEXT = 'None within the mapped area';

export interface NeighbourhoodRow {
  category: AmenityCategory;
  label: string;
  nearest: AmenityPoint | null;
  /** Straight-line local-metre distance, null when the category is empty. */
  distanceM: number | null;
}

/** The mean of the projected vertices; a polygon's centre for this lens. */
export function studyMidpoint(plot: LonLat[], origin: LonLat): { x: number; y: number } | null {
  if (!plot.length) return null;
  let x = 0;
  let y = 0;
  for (const point of plot) {
    const local = project(point, origin);
    x += local.x;
    y += local.y;
  }
  return { x: x / plot.length, y: y / plot.length };
}

export function nearestAmenity(
  midpoint: { x: number; y: number },
  origin: LonLat,
  points: readonly AmenityPoint[],
): { point: AmenityPoint; distanceM: number } | null {
  let nearest: { point: AmenityPoint; distanceM: number } | null = null;
  for (const point of points) {
    const local = project(point.lonLat, origin);
    const distanceM = Math.hypot(local.x - midpoint.x, local.y - midpoint.y);
    if (!nearest || distanceM < nearest.distanceM) nearest = { point, distanceM };
  }
  return nearest;
}

/** Walking-time prose at the stated pace: whole minutes, or under a minute. */
export function walkMinutesLabel(distanceM: number): string {
  if (distanceM <= 0) return 'under a minute';
  const minutes = Math.round(distanceM / METRES_PER_MINUTE);
  return minutes === 0 ? 'under a minute' : `about ${minutes} min on foot`;
}

export function neighbourhoodRows(
  plot: LonLat[],
  origin: LonLat,
  points: readonly AmenityPoint[],
): NeighbourhoodRow[] {
  const midpoint = studyMidpoint(plot, origin);
  return CATEGORY_ORDER.map(category => {
    const candidates = points.filter(point => point.category === category);
    const nearest = midpoint ? nearestAmenity(midpoint, origin, candidates) : null;
    return {
      category,
      label: CATEGORY_LABEL[category],
      nearest: nearest?.point ?? null,
      distanceM: nearest ? Math.round(nearest.distanceM) : null,
    };
  });
}

export interface NeighbourhoodPanelProps {
  plot: LonLat[];
  origin: LonLat;
  layer?: AmenitiesLayer;
}

export function NeighbourhoodPanel({ plot, origin, layer = silomAmenities }: NeighbourhoodPanelProps) {
  const rows = useMemo(() => neighbourhoodRows(plot, origin, layer.points), [plot, origin, layer.points]);
  return <section className="neighbourhood" aria-label="Neighbourhood amenities">
    <div className="neighbourhood-heading"><span className="eyebrow">NEIGHBOURHOOD</span><h2>Walking access</h2></div>
    <p className="neighbourhood-intro">Nearest of each to the study&apos;s midpoint, from mapped OpenStreetMap amenities.</p>
    <ul className="neighbourhood-list">
      {rows.map(row => <li key={row.category} className="neighbourhood-row" data-category={row.category} data-distance={row.distanceM ?? undefined}>
        <span className="neighbourhood-category">{row.label}</span>
        {row.nearest && row.distanceM !== null
          ? <span className="neighbourhood-value"><strong>{row.nearest.name}</strong><span>{number(row.distanceM)} m · {walkMinutesLabel(row.distanceM)}</span></span>
          : <span className="neighbourhood-empty">{EMPTY_STATE_TEXT}</span>}
      </li>)}
    </ul>
    <p className="neighbourhood-note">Straight-line distance from the study&apos;s midpoint to each mapped point, not a routed walk. Walking time assumes a steady {number(WALK_PACE_KMH, 1)} km/h pace ({METRES_PER_MINUTE} m per minute). Amenities are searched about 1.2 km beyond the study area, because the nearest one is often outside it.</p>
    <p className="neighbourhood-source">Amenity points © OpenStreetMap contributors · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">ODbL 1.0</a></p>
  </section>;
}
