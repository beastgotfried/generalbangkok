import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { siteContext } from '@sitelens/data';
import { ConstraintPanel } from './ConstraintPanel';

// The suite's include pattern runs apps/**/*.test.ts, so this test avoids JSX
// syntax and builds the element through createElement instead.

const plot = siteContext.presets[0]!.ring;
const origin = siteContext.origin;

function render(targetFloors: number, floorHeightM = 3.2) {
  return renderToStaticMarkup(
    createElement(ConstraintPanel, { plot, origin, targetFloors, floorHeightM }),
  );
}

describe('ConstraintPanel', () => {
  it('distinguishes the evidence statuses in the markup itself', () => {
    const html = render(7);
    // Each status class must appear so the visual distinction cannot be lost
    // by a restyle: the reader needs the axis, not only the colour.
    expect(html).toContain('constraint-item verified');
    expect(html).toContain('constraint-item assumed');
    expect(html).toContain('constraint-item unknown');
    expect(html).toContain('status-chip verified');
    expect(html).toContain('status-chip unknown');
  });

  it('names each buried-utility enquiry instead of guessing a network', () => {
    const html = render(7);
    expect(html).toContain('Metropolitan Electricity Authority');
    expect(html).toContain('Metropolitan Waterworks Authority');
    expect(html).toContain('https://bma-utility.bangkok.go.th/');
    expect(html).toContain('refuses to guess');
  });

  it('states the MRT zone legal basis and flags the unconfirmed citation', () => {
    const html = render(7);
    // The basis that was verified is asserted; the gazette volume and part
    // were not, and the panel must say so rather than print a number that
    // pairs volume 141 with B.E. 2565, which belongs to volume 139.
    expect(html).toContain('MRTA Act');
    expect(html).not.toContain('vol. 141');
    expect(html).toContain('no corridor width is published at usable resolution');
    expect(html).toContain('1:50,000');
    expect(html).toContain('https://www.mrta.co.th/en/announce1/32255');
  });

  it('reports the live distance to the mapped centreline, not the zone', () => {
    const html = render(7);
    expect(html).toMatch(/about [\d,]+ m from the mapped MRT Blue Line centreline/);
    expect(html).toContain('not compliance');
  });

  it('names the rail fixture and its licence alongside the rail rows', () => {
    const html = render(7);
    expect(html).toContain('OpenStreetMap contributors');
    expect(html).toContain('openstreetmap.org/copyright');
  });

  it('follows the storey request but never reads as a clearance', () => {
    const low = render(7);
    expect(low).toContain('7-storey request');
    expect(low).toContain('not a geotechnical clearance');
    expect(low).toContain('not a measurement of this plot');

    const tall = render(100);
    expect(tall).toContain('100-storey request');
    expect(tall).toContain('Piles must reach a dense sand stratum');
    expect(tall).toContain('not a geotechnical clearance');
  });
});
