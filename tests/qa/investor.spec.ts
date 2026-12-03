/**
 * Investor-persona QA. Evidence for docs/review/qa-investor.md.
 * Read-only: drives the visible UI, reads the DOM, exports one JSON.
 * Run: npx playwright test tests/qa/investor.spec.ts
 */
import { test, expect } from '@playwright/test';
import { execSync } from 'node:child_process';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';

const ROOT = '/Users/beastgotfried/project/oss';
const DIR = `${ROOT}/test-results/qa/investor`;
const MIRROR = '/tmp/invqa';
const HEAD = () => { try { return execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim(); } catch { return 'unknown'; } };

async function ready(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.locator('.map-status').filter({ hasText: 'Model updated' }).waitFor();
  await page.waitForTimeout(1400);
}
async function shot(page: import('@playwright/test').Page, name: string) {
  await mkdir(DIR, { recursive: true }); await mkdir(MIRROR, { recursive: true });
  await page.screenshot({ path: `${DIR}/${name}.png` });
  await cp(`${DIR}/${name}.png`, `${MIRROR}/${name}.png`);
}
async function save(name: string, data: unknown) {
  await mkdir(DIR, { recursive: true }); await mkdir(MIRROR, { recursive: true });
  const text = JSON.stringify(data, null, 2);
  await writeFile(`${DIR}/${name}.json`, text); await writeFile(`${MIRROR}/${name}.json`, text);
}
async function setSlider(page: import('@playwright/test').Page, label: string, value: string) {
  await page.locator(`input[aria-label="${label}"]`).fill(value);
  await page.waitForTimeout(900);
  await page.locator('.map-status').filter({ hasText: /Model updated|Study needs attention/ }).waitFor();
}
async function findings(page: import('@playwright/test').Page) {
  return page.locator('.finding').evaluateAll(n => n.map(e => ({
    class: e.className,
    badge: (e.querySelector('.finding-label') as HTMLElement)?.innerText,
    summary: (e.querySelector('summary') as HTMLElement).innerText.replace(/\n/g, ' | '),
  })));
}
async function exportJson(page: import('@playwright/test').Page, name: string) {
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  const download = await dl;
  const raw = await readFile((await download.path())!, 'utf8');
  await writeFile(`${DIR}/${name}.json`, raw); await writeFile(`${MIRROR}/${name}.json`, raw);
  return { filename: download.suggestedFilename(), report: JSON.parse(raw) };
}

test.beforeAll(async () => { await mkdir(DIR, { recursive: true }); await mkdir(MIRROR, { recursive: true }); });

test('1 first view, ledger and checklist', async ({ page }) => {
  const head = HEAD();
  await ready(page);
  await shot(page, '20-baseline');

  const base = {
    head,
    header: await page.locator('.app-header').innerText(),
    plotMetrics: await page.locator('.plot-metrics').innerText(),
    cards: await page.locator('.scheme-choice').evaluateAll(n => n.map(e => (e as HTMLElement).innerText.replace(/\n/g, ' | '))),
    hero: await page.locator('.gfa-total').innerText(),
    ledger: await page.locator('.metrics-ledger dl').innerText(),
    verdict: await page.locator('.verdict-note').innerText(),
    checklist: await page.locator('.checklist-heading').innerText(),
    findings: await findings(page),
    description: await page.locator('.assessment-heading').innerText(),
  };

  // Floor ledger for scheme 1, with the total and the card in one frame.
  await page.locator('.floor-ledger summary').click();
  await page.locator('.floor-ledger table').waitFor();
  await page.locator('.floor-ledger').scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await shot(page, '21-ledger-scheme1');
  const ledger1 = {
    rows: await page.locator('.floor-ledger tbody tr').evaluateAll(rs => rs.map(r => Array.from(r.querySelectorAll('td')).map(c => (c as HTMLElement).innerText))),
    total: await page.locator('.floor-ledger tfoot td').innerText(),
  };

  // Self-check rows in one frame.
  await page.locator('.finding', { hasText: 'Distinct feasible candidates' }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot(page, '50-gfa-card-and-ledger-total');
  await shot(page, '51-self-check-rows');

  // Scheme 2 ledger: the rows do not add up to the printed total.
  await page.locator('.scheme-choice').nth(1).click();
  await page.waitForTimeout(1300);
  await page.locator('.floor-ledger').scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot(page, '22-ledger-scheme2');
  await shot(page, '52-ledger-scheme2-total');
  const rows2 = await page.locator('.floor-ledger tbody tr').evaluateAll(rs => rs.map(r => (r.querySelectorAll('td')[2] as HTMLElement).innerText));
  const ledger2 = {
    rows: rows2,
    sumOfRows: Math.round(rows2.reduce((s, t) => s + Number(t.replace(/[^\d.]/g, '')), 0) * 10) / 10,
    total: await page.locator('.floor-ledger tfoot td').innerText(),
    card: await page.locator('.scheme-area').nth(1).innerText(),
  };
  await page.locator('.scheme-choice').nth(0).click();
  await page.waitForTimeout(1200);

  // Open space: ledger against the permeability finding, same scheme.
  await page.locator('.metrics-ledger').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot(page, '80-metrics-ledger-scheme1');
  const openSpace = await page.locator('.metrics-ledger dl').innerText();
  const perm = page.locator('.finding', { hasText: 'Permeable open-space coverage' });
  await perm.locator('summary').click();
  await perm.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot(page, '81-permeability-finding');
  const permText = (await perm.innerText()).replace(/\n+/g, ' | ');

  const xl = page.locator('.finding', { hasText: 'Extra-large building coverage' });
  await xl.locator('summary').click();
  await xl.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot(page, '82-extra-large-finding');
  const xlText = (await xl.innerText()).replace(/\n+/g, ' | ');

  const pv = page.locator('.finding', { hasText: 'Plot geometry validity' });
  await pv.locator('summary').click();
  await pv.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot(page, '85-engine-ids');
  const pvText = (await pv.innerText()).replace(/\n+/g, ' | ');

  const budget = page.locator('.finding', { hasText: 'Coupled FAR/OSR GFA budget' });
  await budget.locator('summary').click();
  await budget.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot(page, '86-budget-detail');
  const budgetText = (await budget.innerText()).replace(/\n+/g, ' | ');

  const heightCap = page.locator('.finding', { hasText: 'Absolute height cap' });
  await heightCap.locator('summary').click();
  const heightCapText = (await heightCap.innerText()).replace(/\n+/g, ' | ');

  // Warnings and sources.
  await page.locator('.assessment-warnings summary').click();
  await page.locator('.assessment-warnings').scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot(page, '53-warnings-panel');
  const warnings = await page.locator('.assessment-warnings').innerText();
  await page.getByRole('button', { name: 'Sources', exact: true }).click();
  await page.waitForTimeout(600);
  await shot(page, '54-sources-tab');
  const sources = await page.locator('.sources-content').innerText();
  await page.getByRole('button', { name: 'Assessment', exact: true }).click();
  await page.waitForTimeout(400);

  // Export and compare with the screen.
  const { filename, report } = await exportJson(page, 'export-baseline');
  const a = report.assessment;
  await save('probe-1-baseline', {
    base, ledger1, ledger2, openSpace, permText, xlText, pvText, budgetText, heightCapText,
    warnings, sources,
    filename,
    exportKeys: Object.keys(report),
    exportVerdict: a.verdict,
    exportGfa: a.schemes.map((s: any) => s.metrics.grossFloorAreaM2),
    exportMaxGfa: a.maxGfaM2,
    exportHeight: a.schemes.map((s: any) => s.metrics.heightM),
    exportPlotArea: a.plotAreaM2,
    exportEnvelopeSum: a.envelope.reduce((sum: number, e: any) => sum + e.areaM2, 0),
    exportWarnings: a.warnings,
    exportSiteFindings: a.findings.map((f: any) => `${f.id}:${f.status}:${f.relation}:${f.measured}:${f.limit}`),
    exportSchemeFindings: a.schemes[0].findings.map((f: any) => `${f.id}:${f.status}:${f.relation}:${f.measured}:${f.limit}`),
    roadOptions: await page.locator('select[aria-label="Facing road segment"] option').allTextContents(),
  });

  expect(base.cards[0]).toContain('11,341');
});

test('2 input limits', async ({ page }) => {
  const head = HEAD();
  const out: Record<string, unknown> = { head };
  await ready(page);

  await setSlider(page, 'Target storeys', '1');
  await shot(page, '30-storeys-1');
  out.storeys1 = { cards: await page.locator('.scheme-choice').evaluateAll(n => n.map(e => (e as HTMLElement).innerText.replace(/\n/g, ' | '))), findings: await findings(page) };

  await setSlider(page, 'Target storeys', '30');
  await shot(page, '30-storeys-30');
  out.storeys30 = { cards: await page.locator('.scheme-choice').evaluateAll(n => n.map(e => (e as HTMLElement).innerText.replace(/\n/g, ' | '))), findings: await findings(page) };
  const r30 = await exportJson(page, 'export-storeys30');
  out.storeys30Export = {
    targetFloors: r30.report.scenario.program.targetFloors,
    schemes: r30.report.assessment.schemes.map((s: any) => ({ floors: s.floors.length, height: s.metrics.heightM, gfa: s.metrics.grossFloorAreaM2 })),
    envelopeLevels: r30.report.assessment.envelope.length,
    envelopeTop: r30.report.assessment.envelope[r30.report.assessment.envelope.length - 1].elevationM,
    envelopeSum: r30.report.assessment.envelope.reduce((s: number, e: any) => s + e.areaM2, 0),
  };

  await setSlider(page, 'Target storeys', '7');
  await setSlider(page, 'Target coverage', '80');
  await shot(page, '30-coverage-80');
  const r80 = await exportJson(page, 'export-coverage80');
  out.coverage80 = {
    cards: await page.locator('.scheme-area').allInnerTexts(),
    ledger: await page.locator('.metrics-ledger dl').innerText(),
    target: r80.report.scenario.program.coverageRatio,
    achieved: r80.report.assessment.schemes.map((s: any) => s.metrics.footprintAreaM2 / s.metrics.plotAreaM2),
    findings: (await findings(page)).filter(f => /Ground coverage/.test(f.summary)),
  };

  await setSlider(page, 'Target coverage', '60');
  await setSlider(page, 'Floor-to-floor', '4.5');
  await shot(page, '30-floorheight-4.5');
  out.floor45 = { cards: await page.locator('.scheme-choice').evaluateAll(n => n.map(e => (e as HTMLElement).innerText.replace(/\n/g, ' | '))) };

  await setSlider(page, 'Floor-to-floor', '3.2');
  await setSlider(page, 'Road reserve width', '40');
  await shot(page, '30-road-40');
  const r40 = await exportJson(page, 'export-road40');
  out.road40 = {
    status: await page.locator('.map-status').innerText(),
    alertCount: await page.locator('.map-error').count(),
    cards: await page.locator('.scheme-area').allInnerTexts(),
    row: (await findings(page)).filter(f => /Road reserve overlap/.test(f.summary)),
    measured: r40.report.assessment.findings.find((f: any) => f.id === 'road-reserve-overlap'),
  };

  await setSlider(page, 'Road reserve width', '10.5');
  await setSlider(page, 'Boundary setback', '10');
  await shot(page, '30-setback-10');
  out.setback10 = { cards: await page.locator('.scheme-area').allInnerTexts(), ledger: await page.locator('.metrics-ledger dl').innerText() };

  await save('probe-2-limits', out);
});

test('3 controls and failure state', async ({ page }) => {
  const head = HEAD();
  const out: Record<string, unknown> = { head };
  await ready(page);

  // A road 244 m away is offered as the facing road.
  const options = await page.locator('select[aria-label="Facing road segment"] option').allTextContents();
  const far = options[options.length - 1]!;
  await page.locator('select[aria-label="Facing road segment"]').selectOption({ label: far });
  await page.waitForTimeout(1600);
  await shot(page, '61-far-road');
  out.farRoad = {
    chosen: far,
    closedControl: await page.locator('select[aria-label="Facing road segment"]').evaluate(s => (s as HTMLSelectElement).selectedOptions[0]?.text),
    gfa: await page.locator('.gfa-total strong').innerText(),
    checklist: await page.locator('.checklist-heading').innerText(),
    optionCount: options.length,
    repeatCount: options.length - new Set(options).size,
  };

  // Preset switch.
  await page.locator('select[aria-label="Example geometry"]').selectOption({ label: 'Courtyard study' });
  await page.waitForTimeout(1700);
  await shot(page, '60-preset-courtyard-study');
  out.courtyard = { metric: await page.locator('.plot-metrics').innerText(), gfa: await page.locator('.gfa-total strong').innerText() };

  await page.locator('select[aria-label="Example geometry"]').selectOption({ label: 'Study boundary' });
  await page.waitForTimeout(1500);

  // Out-of-range vertex reverts without a message.
  await page.locator('.vertex-editor summary').click();
  const lon = page.locator('input[aria-label="Vertex 1 longitude"]');
  const before = await lon.inputValue();
  await lon.fill('0');
  await lon.blur();
  await page.waitForTimeout(700);
  await shot(page, '62-vertex-rejected');
  out.vertex = { before, after: await lon.inputValue(), status: await page.locator('.map-status').innerText() };

  // Draw a boundary across the road: the app rejects it and hides the failure.
  await page.getByRole('button', { name: 'Draw a new boundary' }).click();
  await page.waitForTimeout(700);
  const box = (await page.locator('.canvas-container').boundingBox())!;
  for (const [fx, fy] of [[0.45, 0.35], [0.62, 0.35], [0.62, 0.55], [0.45, 0.55]]) {
    await page.mouse.click(box.x + box.width * fx!, box.y + box.height * fy!);
    await page.waitForTimeout(200);
  }
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2200);
  await shot(page, '65-after-draw');
  await shot(page, '70-fail-state');
  out.drawn = {
    status: await page.locator('.map-status').innerText(),
    error: (await page.locator('.map-error').innerText()).replace(/\n+/g, ' | '),
    checklist: await page.locator('.checklist-heading').innerText(),
    plot: (await page.locator('.plot-metrics').innerText()).replace(/\n+/g, ' | '),
    findings: await findings(page),
    exportDisabled: await page.getByRole('button', { name: 'Export JSON' }).isDisabled(),
  };

  await save('probe-3-controls', out);
});

test('4 plan and street views', async ({ page }) => {
  const head = HEAD();
  await ready(page);
  await page.waitForTimeout(800);

  // 3D with the overlays off: seven identical plates, no step-back.
  await page.locator('.layer-controls label', { hasText: 'Existing context' }).locator('input').uncheck();
  await page.locator('.layer-controls label', { hasText: 'Height envelope' }).locator('input').uncheck();
  await page.waitForTimeout(800);
  await shot(page, '84-envelope-off');

  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page.waitForTimeout(1800);
  await shot(page, '41-view-plan');
  const plan = { caption: (await page.locator('.map-caption').innerText()).replace(/\n/g, ' | '), status: await page.locator('.map-status').innerText() };

  await page.getByRole('button', { name: 'Street', exact: true }).click();
  await page.waitForTimeout(2200);
  await shot(page, '42-view-street');
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(900);
  await shot(page, '43-view-street-walk');
  const street = { caption: (await page.locator('.map-caption').innerText()).replace(/\n/g, ' | '), status: await page.locator('.map-status').innerText() };

  await save('probe-4-views', { head, plan, street });
});
