import type { Bounds2, Point2 } from '@sitelens/domain';

/** Mouse wheels report lines, trackpads report pixels; one line is this many pixels. */
export const WHEEL_PX_PER_LINE = 30;

/**
 * Uniform 2D spatial hash grid in local metres with numeric cell keys.
 *
 * Replaces linear O(N) scans over 1,600+ footprints, 2,500+ street segments,
 * and land-use regions with direct O(1) cell lookups and an expanding-ring
 * nearest-neighbour search.
 */
export class SpatialGrid<T> {
  private readonly cells = new Map<number, T[]>();
  private readonly items: T[] = [];
  private readonly cellSize: number;

  constructor(cellSizeM = 40) {
    this.cellSize = cellSizeM;
  }

  private cellCoord(value: number): number {
    return Math.floor(value / this.cellSize);
  }

  private key(cx: number, cy: number): number {
    return (cx + 131072) * 262144 + (cy + 131072);
  }

  insert(bounds: Bounds2, item: T): void {
    this.items.push(item);
    const minCx = this.cellCoord(bounds.minX);
    const maxCx = this.cellCoord(bounds.maxX);
    const minCy = this.cellCoord(bounds.minY);
    const maxCy = this.cellCoord(bounds.maxY);
    for (let cx = minCx; cx <= maxCx; cx += 1) {
      for (let cy = minCy; cy <= maxCy; cy += 1) {
        const k = this.key(cx, cy);
        let bucket = this.cells.get(k);
        if (!bucket) {
          bucket = [];
          this.cells.set(k, bucket);
        }
        bucket.push(item);
      }
    }
  }

  get size(): number {
    return this.items.length;
  }

  queryPoint(point: Point2): readonly T[] {
    return this.cells.get(this.key(this.cellCoord(point.x), this.cellCoord(point.y))) ?? [];
  }

  queryBounds(bounds: Bounds2): T[] {
    const minCx = this.cellCoord(bounds.minX);
    const maxCx = this.cellCoord(bounds.maxX);
    const minCy = this.cellCoord(bounds.minY);
    const maxCy = this.cellCoord(bounds.maxY);
    if (minCx === maxCx && minCy === maxCy) {
      return [...(this.cells.get(this.key(minCx, minCy)) ?? [])];
    }
    const seen = new Set<T>();
    for (let cx = minCx; cx <= maxCx; cx += 1) {
      for (let cy = minCy; cy <= maxCy; cy += 1) {
        const bucket = this.cells.get(this.key(cx, cy));
        if (!bucket) continue;
        for (const item of bucket) seen.add(item);
      }
    }
    return [...seen];
  }

  /**
   * Expanding-ring nearest search. Evaluates candidates inside cells around
   * `target` and stops once the next ring's minimum possible distance exceeds
   * the best distance found so far.
   */
  nearest<R>(
    target: Point2,
    score: (item: T) => { distanceM: number; result: R } | null,
    maxDistanceM = Number.POSITIVE_INFINITY,
  ): { distanceM: number; result: R } | null {
    if (this.items.length === 0) return null;
    const baseCx = this.cellCoord(target.x);
    const baseCy = this.cellCoord(target.y);
    const visited = new Set<T>();
    let bestDistanceM = Number.POSITIVE_INFINITY;
    let bestResult: { distanceM: number; result: R } | null = null;
    const maxRings = Number.isFinite(maxDistanceM)
      ? Math.ceil(maxDistanceM / this.cellSize) + 1
      : 40;

    const visitCell = (cx: number, cy: number) => {
      const bucket = this.cells.get(this.key(cx, cy));
      if (!bucket) return;
      for (const item of bucket) {
        if (visited.has(item)) continue;
        visited.add(item);
        const scored = score(item);
        if (!scored || scored.distanceM > maxDistanceM) continue;
        if (scored.distanceM < bestDistanceM) {
          bestDistanceM = scored.distanceM;
          bestResult = scored;
        }
      }
    };

    let exhaustedByDistance = false;
    for (let ring = 0; ring <= maxRings; ring += 1) {
      const minRingDistance = ring <= 1 ? 0 : (ring - 1) * this.cellSize;
      if (bestResult !== null && minRingDistance > bestDistanceM) {
        exhaustedByDistance = true;
        break;
      }
      if (ring === 0) {
        visitCell(baseCx, baseCy);
      } else {
        for (let dx = -ring; dx <= ring; dx += 1) {
          visitCell(baseCx + dx, baseCy - ring);
          visitCell(baseCx + dx, baseCy + ring);
        }
        for (let dy = -ring + 1; dy <= ring - 1; dy += 1) {
          visitCell(baseCx - ring, baseCy + dy);
          visitCell(baseCx + ring, baseCy + dy);
        }
      }
      if (visited.size === this.items.length) {
        exhaustedByDistance = true;
        break;
      }
    }

    // Complete scan if the search hit the ring cap without proving optimality.
    if (!exhaustedByDistance && !Number.isFinite(maxDistanceM) && visited.size < this.items.length) {
      for (const item of this.items) {
        if (visited.has(item)) continue;
        const scored = score(item);
        if (!scored) continue;
        if (scored.distanceM < bestDistanceM) {
          bestDistanceM = scored.distanceM;
          bestResult = scored;
        }
      }
    }
    return bestResult;
  }
}
