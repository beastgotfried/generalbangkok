import { useMemo, useRef, type MouseEvent } from 'react';
import { ArrowsOutIcon, ArrowsInIcon, MapPinIcon } from '@phosphor-icons/react';
import type { LandUseClass, LonLat, SiteContext } from '@sitelens/domain';

/**
 * Land-use overview of the study area, and the way into a part of it.
 *
 * Mapped land use only. Land carrying no OSM landuse tag is simply absent, and
 * absence is drawn as nothing rather than as a class, because unmapped is not a
 * use. This is volunteer-contributed land use, never a zoning determination.
 */
const CLASS_COLOR: Record<LandUseClass, string> = {
  residential: '#6b8fb5',
  commercial: '#c9975a',
  retail: '#c57060',
  industrial: '#9080a8',
  civic: '#75a396',
  green: '#6f9463',
  other: '#5d6a73',
};

/** Only classes actually present in Silom are worth a legend row. */
const CLASS_LABEL: Record<LandUseClass, string> = {
  residential: 'Residential',
  commercial: 'Commercial',
  retail: 'Retail',
  industrial: 'Industrial',
  civic: 'Civic',
  green: 'Open space',
  other: 'Other',
};

const VIEW = 100;
/** Named regions offered as keyboard targets when the map is enlarged. */
const MAX_REGION_SHORTCUTS = 8;

/** Ray casting on the outer ring, in the lon/lat the ring is stored in. */
function ringContains(ring: readonly LonLat[], point: LonLat): boolean {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const [ax, ay] = ring[index]!;
    const [bx, by] = ring[previous]!;
    if ((ay > point[1]) !== (by > point[1])
      && point[0] < ((bx - ax) * (point[1] - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

const ringViewArea = (ring: readonly [number, number][]): number => {
  let twice = 0;
  for (let index = 0; index < ring.length; index += 1) {
    const [ax, ay] = ring[index]!;
    const [bx, by] = ring[(index + 1) % ring.length]!;
    twice += ax * by - bx * ay;
  }
  return Math.abs(twice) / 2;
};

export interface MiniMapProps {
  context: SiteContext;
  plot: LonLat[];
  /** Where the street view is standing, when that view is open. */
  walker?: { position: LonLat; yaw: number } | null;
  expanded: boolean;
  onToggleExpand: () => void;
  /**
   * A reader picked somewhere to work. The name is the mapped region they
   * landed in, or null for land carrying no land-use tag — which is most of
   * Silom, and still a legitimate place to put a study.
   */
  onTeleport: (at: LonLat, regionName: string | null) => void;
}

export function MiniMap({ context, plot, walker, expanded, onToggleExpand, onTeleport }: MiniMapProps) {
  const svg = useRef<SVGSVGElement>(null);
  const [west, south, east, north] = context.bbox;
  // Equirectangular is adequate for one square kilometre of overview, and the
  // minimap is never measured against. Metric work stays in EPSG:32647.
  const toView = useMemo(() => (point: LonLat) => {
    const x = ((point[0] - west) / (east - west)) * VIEW;
    const y = VIEW - ((point[1] - south) / (north - south)) * VIEW;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }, [west, south, east, north]);
  const toLonLat = useMemo(() => (x: number, y: number): LonLat => [
    west + (x / VIEW) * (east - west),
    south + ((VIEW - y) / VIEW) * (north - south),
  ], [west, south, east, north]);

  const areas = useMemo(
    () => context.landUse.map(area => ({
      id: area.id,
      landUseClass: area.class,
      name: area.name,
      ring: area.rings[0],
      // The outer ring is enough at this scale; holes are not legible at 100 px.
      points: area.rings[0]?.map(toView).join(' ') ?? '',
    })).filter(area => area.points),
    [context.landUse, toView],
  );

  const present = useMemo(() => {
    const counts = new Map<LandUseClass, number>();
    for (const area of context.landUse) counts.set(area.class, (counts.get(area.class) ?? 0) + 1);
    return [...counts.entries()].sort((left, right) => right[1] - left[1]);
  }, [context.landUse]);

  /*
   * Named regions, largest first, offered as buttons. Clicking the drawing is
   * the quick way in; a named list is the one a keyboard reaches, and it also
   * answers "where can I work" without hunting for a shape big enough to hit.
   */
  const shortcuts = useMemo(() => areas
    .filter(area => area.name && area.ring)
    .map(area => {
      const view = area.ring!.map(point => toView(point).split(',').map(Number) as [number, number]);
      const centre = toLonLat(
        view.reduce((sum, [x]) => sum + x, 0) / view.length,
        view.reduce((sum, [, y]) => sum + y, 0) / view.length,
      );
      return { id: area.id, name: area.name!, klass: area.landUseClass, at: centre, size: ringViewArea(view) };
    })
    .sort((left, right) => right.size - left.size)
    .filter((area, index, all) => all.findIndex(other => other.name === area.name) === index)
    .slice(0, MAX_REGION_SHORTCUTS), [areas, toView, toLonLat]);

  const plotPoints = plot.map(toView).join(' ');
  // A 60 m plot is under 6% of a 1 km frame, so at true scale it is almost
  // invisible. A locator ring makes it findable without exaggerating its size.
  const locator = useMemo(() => {
    if (!plot.length) return null;
    const points = plot.map(point => toView(point).split(',').map(Number) as [number, number]);
    return {
      x: points.reduce((sum, [x]) => sum + x, 0) / points.length,
      y: points.reduce((sum, [, y]) => sum + y, 0) / points.length,
    };
  }, [plot, toView]);
  const walkerView = useMemo(() => {
    if (!walker) return null;
    const [x, y] = toView(walker.position).split(',').map(Number) as [number, number];
    return { x, y, degrees: (-walker.yaw * 180) / Math.PI };
  }, [walker, toView]);
  const summary = present.map(([name, count]) => `${CLASS_LABEL[name]} ${count}`).join(', ');

  /*
   * A click anywhere on the drawing is a destination, not only a click on a
   * mapped shape: requiring a shape would refuse most of Silom, which carries
   * no land-use tag at all and is where most of these studies actually sit.
   * The region underneath only supplies the name.
   */
  const pick = (event: MouseEvent<SVGSVGElement>) => {
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return;
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const at = toLonLat(local.x, local.y);
    const hit = areas.find(area => area.ring && ringContains(area.ring, at));
    onTeleport(at, hit?.name ?? null);
  };

  return <figure className={`mini-map ${expanded ? 'is-expanded' : ''}`}>
    <div className="mini-map-head">
      <strong>{expanded ? 'Pick a region to work in' : 'Study area'}</strong>
      <button className="icon-button" onClick={onToggleExpand}
        aria-expanded={expanded}
        aria-label={expanded ? 'Shrink the area map' : 'Enlarge the area map to pick a region'}>
        {expanded ? <ArrowsInIcon /> : <ArrowsOutIcon />}
      </button>
    </div>
    <svg ref={svg} viewBox={`0 0 ${VIEW} ${VIEW}`} role="img" onClick={pick}
      aria-label={`Mapped land use across the ${context.name} study area: ${summary}. The study boundary is marked. Click anywhere to move the plan there and start placing a plot.`}>
      <rect x="0" y="0" width={VIEW} height={VIEW} fill="#16242a" />
      {areas.map(area => (
        <polygon key={area.id} points={area.points} fill={CLASS_COLOR[area.landUseClass]} fillOpacity={0.55} />
      ))}
      {locator && <circle className="mini-map-locator" cx={locator.x} cy={locator.y} r="8" />}
      {plotPoints && <polygon className="mini-map-plot" points={plotPoints} />}
      {walkerView && (
        // Local metres run y north, the view runs y down, so the heading is
        // mirrored. Drawing the walker from the same bbox mapping as the land
        // use is what makes this a check on alignment rather than a decoration.
        <polygon
          className="mini-map-walker"
          points="4,0 -2.5,2.6 -2.5,-2.6"
          transform={`translate(${walkerView.x} ${walkerView.y}) rotate(${walkerView.degrees})`}
        />
      )}
    </svg>
    <figcaption>
      {expanded && !!shortcuts.length && <ul className="mini-map-regions">
        {shortcuts.map(area => (
          <li key={area.id}><button className="mini-map-region" onClick={() => onTeleport(area.at, area.name)}>
            <span style={{ background: CLASS_COLOR[area.klass] }} />
            <span className="mini-map-region-name">{area.name}</span>
            <MapPinIcon />
          </button></li>
        ))}
      </ul>}
      <ul>
        {present.map(([name]) => (
          <li key={name}><span style={{ background: CLASS_COLOR[name] }} />{CLASS_LABEL[name]}</li>
        ))}
      </ul>
      <small>{expanded
        ? 'Click the map or a region to move the plan there. Placing a plot starts automatically.'
        : 'Mapped land use. Unmapped land is blank, not empty.'}</small>
    </figcaption>
  </figure>;
}
