import { useEffect, useMemo, useRef, type MouseEvent } from 'react';
import { ArrowsOutIcon, ArrowsInIcon, MapPinIcon } from '@phosphor-icons/react';
import type { LandUseClass, LonLat, Point2, SiteContext } from '@sitelens/domain';
import { pointInRing, ringArea, ringCentroid } from '@sitelens/engine';
import { LAND_USE_COLOR as CLASS_COLOR, LAND_USE_LABEL as CLASS_LABEL } from './land-use-style';
import type { WalkerPose } from './street-graph';

/** Land-use overview of the study area, and the way into a part of it. */
const VIEW = 100;
/** Named regions offered as keyboard targets when the map is enlarged. */
const MAX_REGION_SHORTCUTS = 8;

const toLonLatPoint = (point: LonLat): Point2 => ({ x: point[0], y: point[1] });

export interface MiniMapProps {
  context: SiteContext;
  plot: LonLat[];
  /** Where the street view is standing, when that view is open. */
  walker?: WalkerPose | null;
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
  const figureRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const wasExpandedRef = useRef(false);
  const svg = useRef<SVGSVGElement>(null);
  const [west, south, east, north] = context.bbox;

  useEffect(() => {
    if (expanded) {
      wasExpandedRef.current = true;
      toggleRef.current?.focus({ preventScroll: true });
    } else if (wasExpandedRef.current) {
      wasExpandedRef.current = false;
      toggleRef.current?.focus({ preventScroll: true });
    }
  }, [expanded]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        // Prevent Escape from leaking into Plan draw/place handlers behind the modal.
        event.stopImmediatePropagation();
        onToggleExpand();
        return;
      }
      if (event.key === 'Tab' && figureRef.current) {
        const focusables = [...figureRef.current.querySelectorAll<HTMLElement>('button, [href], [tabindex]:not([tabindex="-1"])')];
        if (!focusables.length) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [expanded, onToggleExpand]);

  const toViewPoint = useMemo(() => (point: LonLat): Point2 => ({
    x: ((point[0] - west) / (east - west)) * VIEW,
    y: VIEW - ((point[1] - south) / (north - south)) * VIEW,
  }), [west, south, east, north]);
  const toView = useMemo(() => (point: LonLat) => {
    const p = toViewPoint(point);
    return `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
  }, [toViewPoint]);
  const toLonLat = useMemo(() => (x: number, y: number): LonLat => [
    west + (x / VIEW) * (east - west),
    south + ((VIEW - y) / VIEW) * (north - south),
  ], [west, south, east, north]);

  const areas = useMemo(
    () => context.landUse.map(area => {
      const outer = area.rings[0];
      return {
        id: area.id,
        landUseClass: area.class,
        name: area.name,
        ringPoints: outer?.map(toLonLatPoint),
        points: outer?.map(toView).join(' ') ?? '',
        viewPoints: outer?.map(toViewPoint),
      };
    }).filter(area => area.points),
    [context.landUse, toView, toViewPoint],
  );

  const present = useMemo(() => {
    const counts = new Map<LandUseClass, number>();
    for (const area of context.landUse) counts.set(area.class, (counts.get(area.class) ?? 0) + 1);
    return [...counts.entries()].sort((left, right) => right[1] - left[1]);
  }, [context.landUse]);

  const shortcuts = useMemo(() => areas
    .filter(area => area.name && area.viewPoints)
    .map(area => {
      const view = area.viewPoints!;
      const mean = ringCentroid(view);
      const centre = toLonLat(mean.x, mean.y);
      return { id: area.id, name: area.name!, klass: area.landUseClass, at: centre, size: ringArea(view) };
    })
    .sort((left, right) => right.size - left.size)
    .filter((area, index, all) => all.findIndex(other => other.name === area.name) === index)
    .slice(0, MAX_REGION_SHORTCUTS), [areas, toLonLat]);

  const plotPoints = plot.map(toView).join(' ');
  const locator = useMemo(() => {
    if (!plot.length) return null;
    const points = plot.map(toViewPoint);
    const { x, y } = ringCentroid(points);
    const radius = Math.max(...points.map(p => Math.hypot(p.x - x, p.y - y)));
    return { x, y, r: Math.max(7, Math.min(20, radius + 3.5)) };
  }, [plot, toViewPoint]);
  const walkerView = useMemo(() => {
    if (!walker) return null;
    const { x, y } = toViewPoint(walker.position);
    return { x, y, degrees: (-walker.yaw * 180) / Math.PI };
  }, [walker, toViewPoint]);
  const summary = present.map(([name, count]) => `${CLASS_LABEL[name]} ${count}`).join(', ');

  /*
   * Clicking the collapsed locator enlarges it instead of hijacking 3D or
   * Street into Plan place mode; once enlarged, clicking anywhere picks a
   * destination cleanly.
   */
  const pick = (event: MouseEvent<SVGSVGElement>) => {
    if (!expanded) {
      onToggleExpand();
      return;
    }
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return;
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const at = toLonLat(local.x, local.y);
    const pt = toLonLatPoint(at);
    const hit = areas.find(area => area.ringPoints && pointInRing(pt, area.ringPoints));
    onTeleport(at, hit?.name ?? null);
  };

  return <>
    {expanded && <div className="mini-map-backdrop" aria-hidden="true" onClick={onToggleExpand} />}
    <figure
      ref={figureRef}
      className={`mini-map ${expanded ? 'is-expanded' : ''}`}
      role={expanded ? 'dialog' : undefined}
      aria-modal={expanded ? true : undefined}
      aria-label={expanded ? 'Study area map and region picker' : undefined}
    >
      <div className="mini-map-head" onClick={!expanded ? onToggleExpand : undefined}>
        <strong>{expanded ? 'Pick a region to work in' : 'Study area'}</strong>
        <button
          ref={toggleRef}
          className="icon-button"
          onClick={event => { event.stopPropagation(); onToggleExpand(); }}
          aria-expanded={expanded}
          aria-label={expanded ? 'Shrink the area map' : 'Enlarge the area map to pick a region'}
        >
          {expanded ? <ArrowsInIcon /> : <ArrowsOutIcon />}
        </button>
      </div>
      <svg ref={svg} viewBox={`0 0 ${VIEW} ${VIEW}`} role={expanded ? 'application' : 'img'} onClick={pick}
        aria-label={expanded
          ? `Mapped land use across the ${context.name} study area: ${summary}. Click anywhere to move the plan there and start placing a plot.`
          : `Mapped land use across the ${context.name} study area: ${summary}. Click to enlarge and pick a region.`}>
        <rect x="0" y="0" width={VIEW} height={VIEW} fill="#16242a" />
        {areas.map(area => (
          <polygon key={area.id} points={area.points} fill={CLASS_COLOR[area.landUseClass]} fillOpacity={0.55} />
        ))}
        {locator && <circle className="mini-map-locator" cx={locator.x} cy={locator.y} r={locator.r} />}
        {plotPoints && <polygon className="mini-map-plot" points={plotPoints} />}
        {walkerView && (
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
        <ul className="mini-map-legend">
          {present.map(([name]) => (
            <li key={name}><span style={{ background: CLASS_COLOR[name] }} />{CLASS_LABEL[name]}</li>
          ))}
        </ul>
        <small>{expanded
          ? 'Unmapped land is blank, not empty. Click the map or a region to move the plan and place a plot.'
          : 'Mapped land use. Unmapped land is blank, not empty. Click to enlarge.'}</small>
      </figcaption>
    </figure>
  </>;
}
