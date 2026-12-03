import { useMemo } from 'react';
import type { LandUseClass, LonLat, SiteContext } from '@sitelens/domain';

/**
 * Land-use overview of the study area.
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

export interface MiniMapProps {
  context: SiteContext;
  plot: LonLat[];
  /** Where the street view is standing, when that view is open. */
  walker?: { position: LonLat; yaw: number } | null;
}

export function MiniMap({ context, plot, walker }: MiniMapProps) {
  const [west, south, east, north] = context.bbox;
  // Equirectangular is adequate for one square kilometre of overview, and the
  // minimap is never measured against. Metric work stays in EPSG:32647.
  const toView = useMemo(() => (point: LonLat) => {
    const x = ((point[0] - west) / (east - west)) * VIEW;
    const y = VIEW - ((point[1] - south) / (north - south)) * VIEW;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }, [west, south, east, north]);

  const areas = useMemo(
    () => context.landUse.map(area => ({
      id: area.id,
      landUseClass: area.class,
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

  return <figure className="mini-map">
    <svg viewBox={`0 0 ${VIEW} ${VIEW}`} role="img"
      aria-label={`Mapped land use across the ${context.name} study area: ${summary}. The study boundary is marked.`}>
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
      <ul>
        {present.map(([name]) => (
          <li key={name}><span style={{ background: CLASS_COLOR[name] }} />{CLASS_LABEL[name]}</li>
        ))}
      </ul>
      <small>Mapped land use. Unmapped land is blank, not empty.</small>
    </figcaption>
  </figure>;
}
