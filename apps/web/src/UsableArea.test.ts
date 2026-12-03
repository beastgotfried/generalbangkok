// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { referenceRules, siteContext } from '@sitelens/data';
import type { Assessment, LonLat } from '@sitelens/domain';
import { breakdownUsableArea, evaluateScenario } from '@sitelens/engine';
import { initialScenario } from './storage';
import { UsableArea, visibleRegions, type UsableAreaRegion } from './UsableArea';

let root: Root | null = null;

afterEach(() => {
  root?.unmount();
  root = null;
  document.body.innerHTML = '';
});

// The concurrent root commits asynchronously, so the initial render goes
// through act; without it the panel probes race an empty container.
async function mount(assessment: Assessment, scenario: ReturnType<typeof initialScenario>, sources = referenceRules.sources) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(createElement(UsableArea, { assessment, scenario, sources }));
  });
  return host;
}

function shippedBreakdown() {
  const scenario = initialScenario(siteContext, referenceRules);
  const result = breakdownUsableArea(scenario);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.reason);
  return { scenario, breakdown: result.breakdown, assessment: evaluateScenario(scenario) };
}

const partValues = (host: HTMLElement): number[] =>
  [...host.querySelectorAll<HTMLElement>('.usable-sum [data-part]')].map(node => Number(node.dataset.part));
const totalValue = (host: HTMLElement): number =>
  Number(host.querySelector<HTMLElement>('.usable-sum [data-total]')!.dataset.total);

describe('usable area panel', () => {
  it('states arithmetic that adds up to the plot area', async () => {
    const { scenario, breakdown, assessment } = shippedBreakdown();
    const host = await mount(assessment, scenario);
    expect(host.querySelector('.usable-area')).not.toBeNull();

    const rows = [...host.querySelectorAll('.usable-rows li')];
    expect(rows.length).toBe(visibleRegions(breakdown.regions).length);
    expect(rows.map(row => row.querySelector('.usable-label')?.textContent)).toEqual([
      'Net buildable',
      'Side and rear setback',
      'Unassigned remainder',
    ]);

    // The reader's arithmetic check: the printed rows must total the printed
    // plot total, and that total must be the plot area at the stated precision.
    const total = totalValue(host);
    const parts = partValues(host);
    expect(parts.length).toBe(rows.length);
    expect(parts.reduce((sum, value) => sum + value, 0)).toBeCloseTo(total, 2);
    expect(total).toBeCloseTo(breakdown.plotAreaM2, 1);

    const balance = host.querySelector('.usable-balance')!.textContent ?? '';
    expect(balance).toContain('100.0%');
    expect(balance).toContain('column equals the plot area');

    // A citable source is linked for a visible region.
    expect(host.querySelector('.usable-source a')).not.toBeNull();
    expect(host.querySelector('.usable-source a')?.getAttribute('href')?.length).toBeGreaterThan(0);
  });

  it('never draws a zero-width bar segment and keeps row and bar in step', async () => {
    const { scenario, breakdown, assessment } = shippedBreakdown();
    const host = await mount(assessment, scenario);
    // The shipped study sits outside the road corridor: its empty regions
    // must not reach the bar, and no segment may be so thin it renders as a
    // hairline instead of land.
    const segments = [...host.querySelectorAll<HTMLElement>('.usable-bar span')];
    expect(segments.length).toBe(2);
    for (const segment of segments) {
      const basis = Number.parseFloat(segment.style.flexBasis);
      expect(basis).toBeGreaterThanOrEqual(0.5);
    }
    const sums = breakdown.regions.reduce((total, region) => total + region.areaM2, 0);
    expect(sums).toBeCloseTo(breakdown.plotAreaM2, 9);
  });

  it('drops empty rules and stays exact when the road takes nothing', async () => {
    // A zero boundary setback with the plot clear of the road: every named
    // taker is empty. The buildable row is the whole plot and the bar is one
    // full-width segment, with the sub-display residue on the remainder row.
    const base = initialScenario(siteContext, referenceRules);
    const clearPlot: LonLat[] = [
      [100.5245, 13.724],
      [100.5265, 13.724],
      [100.5265, 13.7249],
      [100.5245, 13.7249],
    ];
    const scenario = { ...base, plot: clearPlot, plotEvidence: 'assumed' as const, rules: { ...base.rules, sideSetbackM: 0 } };
    const result = breakdownUsableArea(scenario);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.reason);

    const shown = visibleRegions(result.breakdown.regions);
    expect(shown.map(region => region.id)).toEqual(['buildable', 'remainder']);
    expect(shown.reduce((sum, region) => sum + region.areaM2, 0)).toBeCloseTo(result.breakdown.plotAreaM2, 6);

    const host = await mount(evaluateScenario(scenario), scenario);
    const labels = [...host.querySelectorAll('.usable-label')].map(node => node.textContent);
    expect(labels).toContain('Net buildable');
    expect(labels).not.toContain('Side and rear setback');
    expect(labels).not.toContain('Road reserve');
    const segments = [...host.querySelectorAll<HTMLElement>('.usable-bar span')];
    expect(segments.length).toBe(1);
    expect(Number.parseFloat(segments[0]!.style.flexBasis)).toBeGreaterThan(99.9);
    const parts = partValues(host);
    expect(parts.reduce((total, value) => total + value, 0)).toBeCloseTo(totalValue(host), 2);
  });

  it('keeps the remainder row only while it is not exactly zero', () => {
    const { breakdown } = shippedBreakdown();
    const regions: UsableAreaRegion[] = breakdown.regions.map(region =>
      region.id === 'remainder' ? { ...region, areaM2: 0, percentOfPlot: 0 } : region,
    );
    expect(visibleRegions(regions).some(region => region.id === 'remainder')).toBe(false);
    // The real shipped remainder is a few square centimetres: small, but it
    // answers for the gap and must stay visible in the rows (not in the bar).
    expect(visibleRegions(breakdown.regions).some(region => region.id === 'remainder')).toBe(true);
    // A rule that took nothing is dropped, whatever the road config is.
    expect(visibleRegions(breakdown.regions).some(region => region.id === 'road-reserve')).toBe(false);
  });
});
