import { useMemo } from 'react';
import { ArrowSquareOutIcon } from '@phosphor-icons/react';
import { foundationPlausibilityNote, physicalConstraints } from '@sitelens/data';
import type { LonLat } from '@sitelens/domain';
import { project } from '@sitelens/engine';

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
      <small>{item.publisher}{item.note ? `. ${item.note}` : ''}</small>
    </li>)}
  </ul>;
}

export function ConstraintPanel({ plot, origin, targetFloors, floorHeightM }: {
  plot: LonLat[];
  origin: LonLat;
  targetFloors: number;
  floorHeightM: number;
}) {
  // The distance to the mapped MRT centreline is the one live measurement, so
  // the constraint list recomputes when the study boundary moves.
  const constraints = useMemo(
    () => physicalConstraints({ plot, origin, toLocal: project }),
    [plot, origin],
  );
  const foundation = foundationPlausibilityNote(targetFloors, floorHeightM);
  return <section className="constraints-panel" aria-label="Physical site constraints">
    <div className="constraints-intro">
      <h2>Physical site constraints</h2>
      <p>Planning rules answer what may be built. These rows answer what the
        site can carry, and who must be asked first. None of them stands in for
        a survey or a utility answer.</p>
    </div>
    <ul className="constraints-legend" aria-label="Evidence legend">
      <li className="legend-verified">Verified. Read from a named source.</li>
      <li className="legend-assumed">Assumed. A cited figure applied to this site.</li>
      <li className="legend-unknown">Unknown. Names the enquiry to make.</li>
    </ul>
    <ol className="constraint-list">
      {constraints.map(constraint => <li key={constraint.id} data-constraint-id={constraint.id} className={`constraint-item ${constraint.status}`}>
        <h3 className="constraint-name"><span>{constraint.name}</span><span className={`status-chip ${constraint.status}`}>{STATUS_LABEL[constraint.status]}</span></h3>
        <p className="constraint-statement">{constraint.statement}</p>
        <p className="constraint-consequence"><strong>For this study.</strong> {constraint.consequence}</p>
        <SupportList constraintId={constraint.id} support={constraint.support} />
      </li>)}
    </ol>
    <div className="foundation-note" data-storeys={foundation.targetFloors}>
      <h3 className="constraint-name"><span>{foundation.name}</span><span className={`status-chip ${foundation.status}`}>{STATUS_LABEL[foundation.status]}</span></h3>
      <p className="constraint-statement">{foundation.statement}</p>
      <p className="constraint-consequence">{foundation.consequence}</p>
      <SupportList constraintId="foundation-note" support={foundation.support} />
    </div>
  </section>;
}
