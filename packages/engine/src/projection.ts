import proj4 from 'proj4';
import type { LonLat, Point2 } from '@sitelens/domain';

/** WGS84 / UTM zone 47N. Projected coordinates are metres, then shifted by the site origin. */
export const PROJECTED_CRS = 'EPSG:32647';
const GEOGRAPHIC_CRS = 'EPSG:4326';
const utmConverter = proj4(GEOGRAPHIC_CRS, PROJECTED_CRS);
const originUtmCache = new Map<string, Point2>();
const MAX_ORIGIN_CACHE = 32;

export function isValidLonLat(value: LonLat): boolean {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1]) &&
    value[0] >= -180 &&
    value[0] <= 180 &&
    value[1] >= -90 &&
    value[1] <= 90
  );
}

export function projectToUtm(lonLat: LonLat): Point2 {
  if (!isValidLonLat(lonLat)) {
    throw new Error('Coordinate must be a finite longitude/latitude pair.');
  }
  const projected = utmConverter.forward([lonLat[0], lonLat[1]]);
  const x = projected[0];
  const y = projected[1];
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error('Projection to EPSG:32647 produced a non-finite coordinate.');
  }
  return { x, y };
}

function originToUtm(origin: LonLat): Point2 {
  if (!isValidLonLat(origin)) {
    throw new Error('Coordinate must be a finite longitude/latitude pair.');
  }
  const key = `${origin[0]},${origin[1]}`;
  const cached = originUtmCache.get(key);
  if (cached) return cached;
  const base = projectToUtm(origin);
  if (originUtmCache.size >= MAX_ORIGIN_CACHE) originUtmCache.clear();
  originUtmCache.set(key, base);
  return base;
}

/** Project a longitude/latitude to local metres relative to the projected site origin. */
export function project(lonLat: LonLat, origin: LonLat): Point2 {
  const point = projectToUtm(lonLat);
  const base = originToUtm(origin);
  return { x: point.x - base.x, y: point.y - base.y };
}

/** Inverse of project. The result is a longitude/latitude pair in EPSG:4326. */
export function unproject(point: Point2, origin: LonLat): LonLat {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new Error('Local point must have finite metre coordinates.');
  }
  const base = originToUtm(origin);
  const projected = utmConverter.inverse([base.x + point.x, base.y + point.y]);
  const longitude = projected[0];
  const latitude = projected[1];
  if (
    typeof longitude !== 'number' ||
    typeof latitude !== 'number' ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(latitude)
  ) {
    throw new Error('Inverse projection produced a non-finite lon/lat pair.');
  }
  return [longitude, latitude];
}
