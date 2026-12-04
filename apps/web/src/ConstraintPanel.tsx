import { useMemo } from 'react';
import { ArrowSquareOutIcon } from '@phosphor-icons/react';
import { DEEP_FOUNDATION_STOREYS, foundationPlausibilityNote, physicalConstraints, silomAmenities } from '@sitelens/data';
import type { BuildingUse, LandUseArea, LonLat } from '@sitelens/domain';
import { project } from '@sitelens/engine';
import { readCharacter } from './AreaCharacter';
import { neighbourhoodRows, walkMinutesLabel } from './Neighbourhood';
import { number } from './format';

/**
 * The physical constraints audit list. Planning rules answer what may be
 * built; this pane answers what the site can carry and who must be asked
 * first. Every row carries the same evidence axis the rest of the product
 * uses, so a reader can tell at a glance what is known, what is assumed, and
 * what still needs an enquiry. Nothing in this component fetches: all rail
 * facts come from the bundled fixture and all other rows from the bundled
 * constraint model.
 */

const STATUS_LABEL: Record<'verified' | 'assumed' | 'unknown', string> = {
  verified: 'Verified',
  assumed: 'Assumed',
  unknown: 'Enquiry required',
};

function SupportList({ constraintId, support }: {
  constraintId: string;
  support: ReturnType<typeof physicalConstraints>[number]['support'];
}) {
  return <ul className="constraint-support">
    {support.map(item => <li key={`${constraintId}-${item.id}`} className={`support-item ${item.kind}`}>
      <span className="support-kind">{item.kind === 'source' ? 'Source' : 'Enquiry'}</span>
      {item.url
        ? <a href={item.url} target="_blank" rel="noreferrer">{item.title}<ArrowSquareOutIcon /></a>
        : <strong className="support-title">{item.title}</strong>}
      <small>{item.publisher}</small>
    </li>)}
  </ul>;
}

export function ConstraintPanel({ plot, origin, targetFloors, floorHeightM, landUse, use }: {
  plot: LonLat[];
  origin: LonLat;
  targetFloors: number;
  floorHeightM: number;
  landUse?: readonly LandUseArea[];
  use?: BuildingUse;
}) {
  // The distance to the mapped MRT centreline is the one live measurement, so
  // the constraint list recomputes when the study boundary moves.
  const constraints = useMemo(
    () => physicalConstraints({ plot, origin, toLocal: project }),
    [plot, origin],
  );
  const foundation = foundationPlausibilityNote(targetFloors, floorHeightM);
  const fitNotes = useMemo(() => {
    const notes: Array<{ tone: 'fit' | 'watch'; label: string; detail: string }> = [];
    const transit = neighbourhoodRows(plot, origin, silomAmenities.points).find(row => row.category === 'transit');
    if (transit?.nearest && transit.distanceM !== null) {
      notes.push({
        tone: transit.distanceM <= 500 ? 'fit' : 'watch',
        label: transit.distanceM <= 500 ? 'Strong transit fit' : 'Longer transit walk',
        detail: `${transit.nearest.name} · ${number(transit.distanceM)} m (${walkMinutesLabel(transit.distanceM)})`,
      });
    }
    if (landUse?.length && use) {
      const reading = readCharacter(plot, origin, landUse);
      const matches = (use === 'condominium' && reading.character === 'residential')
        || (use === 'office' && reading.character === 'commercial');
      const label = matches ? 'Program matches area'
        : reading.character === 'mixed' ? 'Mixed-use block'
        : reading.character === 'unmapped' ? 'Sparse land-use tags'
        : 'Use-area mismatch';
      notes.push({
        tone: matches || reading.character === 'mixed' ? 'fit' : 'watch',
        label,
        detail: `${number(reading.commercialShare * 100)}% commercial/retail · ${number(reading.residentialShare * 100)}% residential`,
      });
    }
    const mrtDist = constraints.find(item => item.id === 'mrt-centreline-distance');
    if (mrtDist) {
      notes.push({
        tone: 'watch',
        label: 'MRT consent check',
        detail: `${mrtDist.statement.replace(/^Plot stands /, '')} Confirm zone with MRTA.`,
      });
    }
    const deep = foundation.targetFloors >= DEEP_FOUNDATION_STOREYS;
    notes.push({
      tone: deep ? 'watch' : 'fit',
      label: deep ? 'Deep-piling cost' : 'Low-rise piling',
      detail: deep
        ? `${foundation.targetFloors} floors (~${foundation.approxHeightM} m) requires piles into dense sand (26–52 m); boreholes required.`
        : `${foundation.targetFloors} floors (~${foundation.approxHeightM} m) stays below the 8-floor deep-piling break; confirm with boreholes.`,
    });
    notes.push({
      tone: 'watch',
      label: 'Pre-design enquiries',
      detail: 'Verify MEA/MWA/BMA/telecom ducts, topographic levels, and plot boreholes.',
    });
    return notes;
  }, [plot, origin, landUse, use, constraints, foundation]);
  return <section className="constraints-panel" aria-label="Physical site constraints">
    <div className="fit-summary" aria-label="Site fit pointers">
      <span className="eyebrow">REGION FIT</span>
      <h2>Points to note</h2>
      <ul className="fit-points">
        {fitNotes.map((item, index) => <li key={index} className={`fit-point is-${item.tone}`}>
          <span className="fit-badge">{item.tone === 'fit' ? 'Fit' : 'Watch'}</span>
          <span><strong>{item.label}:</strong> {item.detail}</span>
        </li>)}
      </ul>
    </div>
    <div className="constraints-intro">
      <h2>Physical site constraints</h2>
    </div>
    <ul className="constraints-legend" aria-label="Evidence legend">
      <li className="legend-verified">Verified</li>
      <li className="legend-assumed">Assumed</li>
      <li className="legend-unknown">Enquiry required</li>
    </ul>
    <ol className="constraint-list">
      {constraints.map(constraint => <li key={constraint.id} data-constraint-id={constraint.id} className={`constraint-item ${constraint.status}`}>
        <h3 className="constraint-name"><span>{constraint.name}</span><span className={`status-chip ${constraint.status}`}>{STATUS_LABEL[constraint.status]}</span></h3>
        <ul className="constraint-points">
          <li className="constraint-statement">{constraint.statement}</li>
          <li className="constraint-consequence"><strong>Action:</strong> {constraint.consequence}</li>
        </ul>
        <SupportList constraintId={constraint.id} support={constraint.support} />
      </li>)}
    </ol>
    <div className="foundation-note" data-storeys={foundation.targetFloors}>
      <h3 className="constraint-name"><span>{foundation.name}</span><span className={`status-chip ${foundation.status}`}>{STATUS_LABEL[foundation.status]}</span></h3>
      <ul className="constraint-points">
        <li className="constraint-statement">{foundation.statement}</li>
        <li className="constraint-consequence"><strong>Scope:</strong> {foundation.consequence}</li>
      </ul>
      <SupportList constraintId="foundation-note" support={foundation.support} />
    </div>
  </section>;
}
