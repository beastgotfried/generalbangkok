import type { LonLat, Point2, Polygon2 } from '@sitelens/domain';
import { COORD_EPS_M, distanceM, isFinitePoint } from './geometry';
import { project } from './projection';

export interface RoadFrame {
  a: Point2;
  b: Point2;
  /** Unit direction from a to b. */
  direction: Point2;
  /** Unit normal that points toward the plot interior. */
  interiorNormal: Point2;
  lengthM: number;
  widthM: number;
  setbackFromCentrelineM: number;
  /** Signed distance from the centreline, positive toward the plot interior. */
  signedInteriorDistance(point: Point2): number;
}

export type RoadFrameResult =
  | { ok: true; frame: RoadFrame; touchesCentreline: boolean }
  | { ok: false; reason: string };

/**
 * Reference screening assumption supplied with the scenario. The value is the minimum
 * distance from the road centreline to the buildable frontage, in metres:
 *   width < 10: 6
 *   10 <= width <= 20: 0.6 * width
 *   width > 20: width / 2 + 2
 */
export function roadSetbackFromCentrelineM(widthM: number): number {
  if (widthM < 10) return 6;
  if (widthM <= 20) return widthM / 2 + widthM / 10;
  return widthM / 2 + 2;
}

export function makeRoadFrame(
  roadA: LonLat,
  roadB: LonLat,
  widthM: number,
  plot: Polygon2,
  origin: LonLat,
): RoadFrameResult {
  if (!Number.isFinite(widthM) || widthM <= 0) {
    return { ok: false, reason: 'Road width must be a finite positive number of metres.' };
  }
  let a: Point2;
  let b: Point2;
  try {
    a = project(roadA, origin);
    b = project(roadB, origin);
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : 'Road projection failed.' };
  }
  if (!isFinitePoint(a) || !isFinitePoint(b)) {
    return { ok: false, reason: 'Road endpoints project to non-finite coordinates.' };
  }
  const lengthM = distanceM(a, b);
  if (lengthM <= COORD_EPS_M) {
    return { ok: false, reason: 'Road endpoints are coincident; a straight frontage needs a non-zero length.' };
  }
  const direction = { x: (b.x - a.x) / lengthM, y: (b.y - a.y) / lengthM };
  const leftNormal = { x: -direction.y, y: direction.x };
  const signedToLeft = plot.outer.map(
    (point) => (point.x - a.x) * leftNormal.x + (point.y - a.y) * leftNormal.y,
  );
  const minimum = Math.min(...signedToLeft);
  const maximum = Math.max(...signedToLeft);
  if (minimum < -COORD_EPS_M && maximum > COORD_EPS_M) {
    return {
      ok: false,
      reason:
        'The road centreline crosses the plot. The engine supports one explicit straight facing frontage and rejects an ambiguous crossing road.',
    };
  }
  if (Math.abs(minimum) <= COORD_EPS_M && Math.abs(maximum) <= COORD_EPS_M) {
    return {
      ok: false,
      reason: 'Every plot vertex lies on the road centreline; the facing side is ambiguous.',
    };
  }
  const interiorNormal = maximum > COORD_EPS_M ? leftNormal : { x: -leftNormal.x, y: -leftNormal.y };
  const touchesCentreline = minimum >= -COORD_EPS_M && minimum <= COORD_EPS_M;
  const setbackFromCentrelineM = roadSetbackFromCentrelineM(widthM);
  const frame: RoadFrame = {
    a,
    b,
    direction,
    interiorNormal,
    lengthM,
    widthM,
    setbackFromCentrelineM,
    signedInteriorDistance(point: Point2): number {
      return (point.x - a.x) * interiorNormal.x + (point.y - a.y) * interiorNormal.y;
    },
  };
  return { ok: true, frame, touchesCentreline };
}

/** Distance from a point to the finite road segment. Used only for a visible scope warning. */
export function distanceToRoadSegmentM(frame: RoadFrame, point: Point2): number {
  const dx = frame.b.x - frame.a.x;
  const dy = frame.b.y - frame.a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared <= 0) return distanceM(point, frame.a);
  const projection = ((point.x - frame.a.x) * dx + (point.y - frame.a.y) * dy) / lengthSquared;
  const clamped = Math.max(0, Math.min(1, projection));
  return distanceM(point, { x: frame.a.x + dx * clamped, y: frame.a.y + dy * clamped });
}