import { test, expect, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';

const DIR = 'test-results/qa/destructive';

type Log = { kind: 'pageerror' | 'console'; type?: string; text: string };

function listen(page: Page, logs: Log[]) {
  page.on('pageerror', error => logs.push({ kind: 'pageerror', text: `PAGEERROR ${error.message}` }));
  page.on('console', message => {
    const text = message.text();
    // Deterministic baseline noise from the renderer libraries.
    if (/THREE\.Clock: This module has been deprecated/.test(text)) return;
    if (/GL Driver Message|GPU stall due to ReadPixels|Automatic fallback to software WebGL/.test(text)) return;
    logs.push({ kind: 'console', type: message.type(), text: `CONSOLE ${message.type()} ${text}` });
  });
}

function report(name: string, logs: Log[]) {
  console.log(`LOGDUMP ${name} ${JSON.stringify(logs, null, 1)}`);
  return logs;
}

async function shot(page: Page, name: string) {
  const path = `${DIR}/${name}.png`;
  await page.screenshot({ path });
  // The shared test-results folder is the default output dir of the project
  // suite; a concurrent run removes it. Keep a copy outside the project.
  mkdirSync('/tmp/slqa/evidence', { recursive: true });
  copyFileSync(path, `/tmp/slqa/evidence/${name}.png`);
  console.log(`shot ${name}`);
}

async function settle(page: Page, timeout = 25_000) {
  await page.locator('.map-status').filter({ hasText: /Model updated|Study needs attention/ }).waitFor({ timeout });
  await page.waitForTimeout(450);
}

async function read(page: Page) {
  return page.evaluate(() => {
    const text = (selector: string) => document.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const num = (selector: string) => {
      const value = document.querySelector(selector)?.textContent?.replace(/[^0-9.\-]/g, '');
      return value ? Number(value) : null;
    };
    const sliders = Array.from(document.querySelectorAll('input[type=range]')).map(input => {
      const el = input as HTMLInputElement;
      return { label: el.getAttribute('aria-label'), value: Number(el.value), min: Number(el.min), max: Number(el.max) };
    });
    const ledger = Array.from(document.querySelectorAll('.metrics-ledger dl > div')).map(row => ({
      key: row.querySelector('dt')?.textContent?.trim() ?? null,
      value: row.querySelector('dd')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
    }));
    return {
      status: text('.map-status'),
      gfa: num('.metrics-ledger .gfa-total strong'),
      ledger,
      heading: text('.assessment-heading h2'),
      schemes: Array.from(document.querySelectorAll('.scheme-choice')).map(el => ({
        text: (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim(),
        active: el.getAttribute('aria-pressed'),
      })),
      skeleton: document.querySelectorAll('.scheme-skeleton').length,
      emptyDesigns: text('.empty-designs'),
      error: text('.map-error p'),
      plot: text('.plot-metrics'),
      checkCount: text('.checklist-heading span'),
      verdict: text('.verdict-note strong'),
      save: text('.save-state'),
      sliders,
      view: document.querySelector('.view-toggle .active')?.textContent?.trim() ?? null,
      drawing: document.querySelector('.plan-view.is-drawing') !== null,
      vertices: Array.from(document.querySelectorAll('.plot-handle')).length,
      toolbar: text('.drawing-toolbar'),
      canExport: !(document.querySelector('.export-button') as HTMLButtonElement | null)?.disabled,
      canvas: document.querySelectorAll('canvas').length,
      scene: document.querySelector('.scene-surface')?.getAttribute('data-scene-state') ?? null,
      street: text('.street-hud strong'),
      figure: text('.plot-metrics strong'),
    };
  });
}

const ignore = (page: Page) => page.locator('.layer-controls, .audit-pane, .inputs-pane');

async function gotoStudy(page: Page) {
  await page.goto('/');
  await page.locator('.map-status').filter({ hasText: /Model updated|Study needs attention/ }).waitFor();
  await page.locator('.scheme-choice').first().waitFor();
  await page.waitForTimeout(600);
}

/** Record every committed DOM state of the status line and the ledger. */
async function startSampler(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __samples: unknown[]; __observer?: MutationObserver };
    w.__samples = [];
    const snapshot = () => ({
      t: Math.round(performance.now()),
      s: document.querySelector('.map-status')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
      gfa: document.querySelector('.metrics-ledger .gfa-total strong')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
      floors: (document.querySelector('input[aria-label="Target storeys"]') as HTMLInputElement | null)?.value ?? null,
      heading: document.querySelector('.assessment-heading h2')?.textContent?.trim() ?? null,
      cards: document.querySelectorAll('.scheme-choice').length,
    });
    let last = JSON.stringify(snapshot());
    w.__samples.push(JSON.parse(last));
    w.__observer = new MutationObserver(() => {
      const value = snapshot();
      const key = JSON.stringify({ s: value.s, gfa: value.gfa, floors: value.floors, heading: value.heading, cards: value.cards });
      if (key === last) return;
      last = key;
      if (w.__samples.length < 8000) w.__samples.push(value);
    });
    w.__observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['value', 'disabled'] });
  });
}

async function stopSampler(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as { __samples: unknown[]; __observer?: MutationObserver };
    w.__observer?.disconnect();
    const samples = w.__samples as { t: number; s: string | null; gfa: string | null; floors: string | null; heading: string | null; cards: number }[];
    return samples;
  });
}

test.describe('destructive', () => {
  test('01 baseline and rapid program input', async ({ page }) => {
    const logs: Log[] = [];
    listen(page, logs);
    await gotoStudy(page);
    const base = await read(page);
    console.log('BASELINE', JSON.stringify(base, null, 1));
    await shot(page, '01-baseline');

    // Slow reference values at each end of "Target storeys".
    const storeys = page.locator('input[aria-label="Target storeys"]');
    await storeys.focus();
    await page.keyboard.press('Home');
    await settle(page);
    const atMin = await read(page);
    await page.keyboard.press('End');
    await settle(page);
    const atMax = await read(page);
    console.log('REFERENCE', JSON.stringify({ atMin: { gfa: atMin.gfa, floors: atMin.sliders.find(s => s.label === 'Target storeys')?.value, ledger: atMin.ledger }, atMax: { gfa: atMax.gfa, floors: atMax.sliders.find(s => s.label === 'Target storeys')?.value, ledger: atMax.ledger } }, null, 1));

    // Hammer end to end, faster than the worker answers.
    await startSampler(page);
    for (let i = 0; i < 12; i += 1) {
      await storeys.focus();
      await page.keyboard.press('Home');
      await page.keyboard.press('End');
    }
    await page.waitForTimeout(150);
    await storeys.focus();
    await page.keyboard.press('Home');
    await page.waitForTimeout(30);
    await page.keyboard.press('End');
    const samples = await stopSampler(page);
    await settle(page);
    const after = await read(page);
    await shot(page, '01-after-hammer');

    // Any frame where the slider and the ledger disagree about which study is on screen.
    const validMin = atMin.gfa;
    const validMax = atMax.gfa;
    const bad = samples.filter(sample => sample.gfa && ((sample.floors === '1' && sample.gfa !== validMin) || (sample.floors === '30' && sample.gfa !== validMax)));
    console.log('SAMPLES', samples.length);
    console.log('SAMPLE-TRACE', JSON.stringify(samples.map(x => [x.t, x.floors, x.gfa, x.s, x.heading, x.cards])));
    console.log('BAD', bad.length, JSON.stringify(bad.slice(0, 12).map(x => [x.t, x.floors, x.gfa, x.s, x.heading, x.cards])));
    console.log('SAMPLED READY GFA VALUES', JSON.stringify([...new Set(samples.filter(s => s.gfa).map(s => `${s.floors}:${s.gfa}`))]));

    expect(after.gfa).toBe(atMax.gfa);
    console.log('RAPID_OK', after.gfa, 'reference', atMax.gfa);
    expect(after.sliders.find(s => s.label === 'Target storeys')?.value).toBe(30);

    // Building type spam mid-recalculation.
    const office = page.getByRole('button', { name: 'Office', exact: true });
    const condo = page.getByRole('button', { name: 'Condominium', exact: true });
    for (let i = 0; i < 8; i += 1) {
      await office.click();
      await condo.click();
    }
    await office.click();
    // Deliberately speed past the recalculation and switch view.
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
    await page.getByRole('button', { name: '3D', exact: true }).click();
    await page.getByRole('button', { name: 'Street', exact: true }).click();
    await page.getByRole('button', { name: '3D', exact: true }).click();
    await settle(page);
    const officeState = await read(page);
    await shot(page, '01-office-after-spam');
    console.log('OFFICE', JSON.stringify({ gfa: officeState.gfa, sliders: officeState.sliders, ledger: officeState.ledger, status: officeState.status, error: officeState.error }, null, 1));

    // Slow reference for office.
    await page.getByRole('button', { name: 'Condominium', exact: true }).click();
    await settle(page);
    await page.getByRole('button', { name: 'Office', exact: true }).click();
    await settle(page);
    const officeSlow = await read(page);
    console.log('OFFICE_SLOW', JSON.stringify({ gfa: officeSlow.gfa, ledger: officeSlow.ledger }, null, 1));
    console.log('LOGS', JSON.stringify(report('01', logs), null, 1));
    expect(officeState.gfa).toBe(officeSlow.gfa);
  });

  test('02 view thrash while recalculating', async ({ page }) => {
    const logs: Log[] = [];
    listen(page, logs);
    await gotoStudy(page);
    const three = page.getByRole('button', { name: '3D', exact: true });
    const plan = page.getByRole('button', { name: 'Plan', exact: true });
    const street = page.getByRole('button', { name: 'Street', exact: true });
    const storeys = page.locator('input[aria-label="Target storeys"]');
    await storeys.focus();
    for (let i = 0; i < 16; i += 1) {
      await page.keyboard.press('End');
      await three.click();
      await plan.click();
      await street.click();
    }
    await page.keyboard.press('Home');
    await settle(page);
    const state = await read(page);
    console.log('AFTER_THRASH', JSON.stringify(state, null, 1));
    await shot(page, '02-after-view-thrash');
    // Does the 3D scene come back at all?
    await three.click();
    await page.waitForTimeout(2500);
    const scene = await read(page);
    console.log('SCENE_AFTER', JSON.stringify({ scene: scene.scene, canvas: scene.canvas, status: scene.status }, null, 1));
    await shot(page, '02-scene-after-thrash');
    console.log('LOGS', JSON.stringify(report('02', logs), null, 1));
    expect(state.error).toBeNull();
  });
});

async function planBox(page: Page) {
  const box = await page.locator('.plan-view > svg[role="img"]').boundingBox();
  if (!box) throw new Error('plan svg missing');
  return box;
}

async function clickPlan(page: Page, nx: number, ny: number) {
  const box = await planBox(page);
  await page.mouse.click(box.x + box.width * nx, box.y + box.height * ny);
}

async function drawRing(page: Page, points: [number, number][]) {
  for (const [x, y] of points) await clickPlan(page, x, y);
}

async function openPlan(page: Page) {
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page.waitForTimeout(250);
}

async function startDrawing(page: Page) {
  await page.getByRole('button', { name: 'Draw a new boundary' }).click();
  await page.waitForTimeout(300);
}

test.describe('drawing', () => {
  test('03 draw: two points, fifty points, keyboard finish', async ({ page }) => {
    const logs: Log[] = [];
    listen(page, logs);
    await gotoStudy(page);
    await openPlan(page);
    await shot(page, '03-plan-before');

    await startDrawing(page);
    await clickPlan(page, 0.44, 0.44);
    await clickPlan(page, 0.56, 0.56);
    const two = await read(page);
    console.log('TWO_POINTS', JSON.stringify({ toolbar: two.toolbar, drawing: two.drawing, error: two.error }, null, 1));
    await shot(page, '03-two-points');
    // Enter with two points must not commit.
    await page.keyboard.press('Enter');
    await page.waitForTimeout(250);
    const afterEnterTwo = await read(page);
    console.log('TWO_ENTER', JSON.stringify({ drawing: afterEnterTwo.drawing, toolbar: afterEnterTwo.toolbar, plot: afterEnterTwo.plot }));

    // Now a normal four-point ring finished with the keyboard.
    await clickPlan(page, 0.5, 0.42);
    await clickPlan(page, 0.58, 0.5);
    console.log('BEFORE_ENTER', JSON.stringify(await read(page).then(s => ({ drawing: s.drawing, toolbar: s.toolbar }))));
    await page.keyboard.press('Enter');
    await page.waitForTimeout(800);
    await settle(page);
    const afterEnter = await read(page);
    console.log('AFTER_ENTER_FINISH', JSON.stringify({ drawing: afterEnter.drawing, plot: afterEnter.plot, error: afterEnter.error, status: afterEnter.status, gfa: afterEnter.gfa }));
    await shot(page, '03-after-enter-finish');

    // Fifty points, hammered as fast as a mouse can click.
    await startDrawing(page);
    const box = await planBox(page);
    for (let i = 0; i < 50; i += 1) {
      const angle = (i / 50) * Math.PI * 2;
      await page.mouse.click(box.x + box.width * (0.5 + 0.12 * Math.cos(angle)), box.y + box.height * (0.5 + 0.12 * Math.sin(angle)), { delay: 0 });
    }
    const fifty = await read(page);
    console.log('FIFTY', JSON.stringify({ toolbar: fifty.toolbar, drawing: fifty.drawing }));
    await shot(page, '03-fifty-points');
    const finishButton = page.locator('.drawing-toolbar').getByRole('button', { name: 'Finish' });
    await finishButton.click();
    await page.waitForTimeout(1500);
    await settle(page, 30_000);
    const fiftyDone = await read(page);
    console.log('FIFTY_DONE', JSON.stringify({ plot: fiftyDone.plot, error: fiftyDone.error, status: fiftyDone.status, gfa: fiftyDone.gfa, checkCount: fiftyDone.checkCount, canExport: fiftyDone.canExport }));
    await shot(page, '03-fifty-done');

    // 70 clicks: the cap must be declared somewhere.
    await startDrawing(page);
    for (let i = 0; i < 70; i += 1) {
      const angle = (i / 70) * Math.PI * 2;
      await page.mouse.click(box.x + box.width * (0.5 + 0.1 * Math.cos(angle)), box.y + box.height * (0.5 + 0.1 * Math.sin(angle)), { delay: 0 });
    }
    const overflow = await read(page);
    console.log('OVERFLOW_70', JSON.stringify({ toolbar: overflow.toolbar, drawing: overflow.drawing }));
    await shot(page, '03-seventy-clicks');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    console.log('LOGS', JSON.stringify(report('03', logs), null, 1));
  });

  test('04 draw: self-crossing, spike, all points one spot', async ({ page }) => {
    const logs: Log[] = [];
    listen(page, logs);
    await gotoStudy(page);
    await openPlan(page);

    // Bowtie: crosses itself.
    await startDrawing(page);
    await drawRing(page, [[0.44, 0.42], [0.58, 0.58], [0.58, 0.42], [0.44, 0.58]]);
    await page.locator('.drawing-toolbar').getByRole('button', { name: 'Finish' }).click();
    await page.waitForTimeout(1800);
    const bow = await read(page);
    console.log('BOWTIE', JSON.stringify({ plot: bow.plot, status: bow.status, error: bow.error, canExport: bow.canExport, checkCount: bow.checkCount, findings: bow.heading, gfa: bow.gfa }, null, 1));
    await shot(page, '04-bowtie');
    const alertText = await page.locator('.map-error').innerText().catch(() => null);
    console.log('BOWTIE_ALERT', JSON.stringify(alertText));
    const validity = await page.locator('.finding').filter({ hasText: 'boundary' }).first().innerText().catch(() => null);
    console.log('BOWTIE_FINDING', JSON.stringify(validity));

    // Recovery: draw a sane ring from the invalid state.
    await startDrawing(page);
    console.log('RECOVERY_START', JSON.stringify(await read(page).then(s => ({ drawing: s.drawing, toolbar: s.toolbar }))));
    await drawRing(page, [[0.3, 0.62], [0.62, 0.66], [0.6, 0.74], [0.28, 0.72]]);
    await page.locator('.drawing-toolbar').getByRole('button', { name: 'Finish' }).click();
    await page.waitForTimeout(1800);
    const recovered = await read(page);
    console.log('RECOVERED', JSON.stringify({ plot: recovered.plot, status: recovered.status, error: recovered.error, gfa: recovered.gfa, canExport: recovered.canExport }, null, 1));
    await shot(page, '04-recovered');

    // Spike: one vertex far out, nearly collinear elsewhere.
    await startDrawing(page);
    await drawRing(page, [[0.3, 0.62], [0.55, 0.62], [0.55, 0.6205], [0.7, 0.62]]);
    await page.locator('.drawing-toolbar').getByRole('button', { name: 'Finish' }).click();
    await page.waitForTimeout(1800);
    const spike = await read(page);
    console.log('SPIKE', JSON.stringify({ plot: spike.plot, status: spike.status, error: spike.error, canExport: spike.canExport, gfa: spike.gfa, checkCount: spike.checkCount }, null, 1));
    await shot(page, '04-spike');

    // All points on one spot.
    await startDrawing(page);
    for (let i = 0; i < 5; i += 1) await clickPlan(page, 0.35, 0.72);
    const sameSpot = await read(page);
    console.log('SAME_SPOT_DRAFT', JSON.stringify({ toolbar: sameSpot.toolbar }));
    await page.locator('.drawing-toolbar').getByRole('button', { name: 'Finish' }).click({ timeout: 5000 }).catch(error => console.log('SAME_SPOT_FINISH_BLOCKED', String(error).slice(0, 200)));
    await page.waitForTimeout(1800);
    const same = await read(page);
    console.log('SAME_SPOT', JSON.stringify({ plot: same.plot, status: same.status, error: same.error, canExport: same.canExport, gfa: same.gfa, vertices: same.vertices }, null, 1));
    await shot(page, '04-same-spot');
    console.log('LOGS', JSON.stringify(report('04', logs), null, 1));
  });

  test('05 draw: switch view, reload, escape, backspace mid-draw', async ({ page }) => {
    const logs: Log[] = [];
    listen(page, logs);
    await gotoStudy(page);
    await openPlan(page);

    await startDrawing(page);
    await drawRing(page, [[0.44, 0.44], [0.56, 0.46], [0.55, 0.56]]);
    const drafted = await read(page);
    console.log('DRAFT', JSON.stringify({ drawing: drafted.drawing, toolbar: drafted.toolbar }));
    await page.getByRole('button', { name: '3D', exact: true }).click();
    await page.waitForTimeout(900);
    const in3d = await read(page);
    console.log('SWITCH_TO_3D', JSON.stringify({ drawing: in3d.drawing, toolbar: in3d.toolbar, view: in3d.view }));
    await shot(page, '05-switched-to-3d');
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
    await page.waitForTimeout(600);
    const backInPlan = await read(page);
    console.log('BACK_TO_PLAN', JSON.stringify({ drawing: backInPlan.drawing, toolbar: backInPlan.toolbar, plot: backInPlan.plot, vertices: backInPlan.vertices }));
    await shot(page, '05-back-in-plan-still-drawing');
    const caption = await page.locator('.map-caption span').first().innerText();
    console.log('CAPTION', JSON.stringify(caption));

    // Escape from the resumed draw mode.
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    console.log('AFTER_ESCAPE', JSON.stringify(await read(page).then(s => ({ drawing: s.drawing, toolbar: s.toolbar }))));

    // Reload mid-draw.
    await startDrawing(page);
    await drawRing(page, [[0.45, 0.45], [0.55, 0.47], [0.54, 0.55]]);
    const beforeReload = await read(page);
    console.log('BEFORE_RELOAD_DRAW', JSON.stringify({ drawing: beforeReload.drawing, toolbar: beforeReload.toolbar }));
    await page.reload();
    await gotoStudyReload(page);
    const afterReload = await read(page);
    console.log('AFTER_RELOAD_DRAW', JSON.stringify({ drawing: afterReload.drawing, toolbar: afterReload.toolbar, plot: afterReload.plot, status: afterReload.status }));

    // Backspace undo inside drawing.
    await openPlan(page);
    await startDrawing(page);
    await drawRing(page, [[0.44, 0.44], [0.56, 0.46], [0.55, 0.56], [0.45, 0.55]]);
    const four = await read(page);
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(250);
    const three = await read(page);
    console.log('BACKSPACE', JSON.stringify({ before: four.toolbar, after: three.toolbar, drawing: three.drawing }));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    console.log('LOGS', JSON.stringify(report('05', logs), null, 1));
  });

  async function gotoStudyReload(page: Page) {
    await page.locator('.map-status').filter({ hasText: /Model updated|Study needs attention/ }).waitFor();
    await page.waitForTimeout(800);
  }
});



test('19 error banner blocks drawing', async ({ page }) => {
  const logs: Log[] = [];
  listen(page, logs);
  await gotoStudy(page);
  await openPlan(page);
  // Create an invalid boundary first.
  await startDrawing(page);
  await drawRing(page, [[0.44, 0.42], [0.58, 0.58], [0.58, 0.42], [0.44, 0.58]]);
  await page.locator('.drawing-toolbar').getByRole('button', { name: 'Finish' }).click();
  await page.waitForTimeout(1500);
  const banner = await page.locator('.map-error').boundingBox();
  console.log('BANNER_BOX', JSON.stringify(banner));
  await shot(page, '19-banner-plan');
  await startDrawing(page);
  const box = await planBox(page);
  console.log('PLAN_BOX', JSON.stringify(box));
  const trace: unknown[] = [];
  for (let i = 0; i < 50; i += 1) {
    const angle = (i / 50) * Math.PI * 2;
    const x = box.x + box.width * (0.5 + 0.12 * Math.cos(angle));
    const y = box.y + box.height * (0.5 + 0.12 * Math.sin(angle));
    const hit = await page.evaluate(([cx, cy]) => {
      const el = document.elementFromPoint(cx as number, cy as number);
      return { tag: el?.tagName ?? null, cls: (el as Element | null)?.getAttribute?.('class') ?? null };
    }, [x, y]);
    await page.mouse.click(x, y, { delay: 0 });
    if (hit.tag !== 'svg' && hit.tag !== 'polyline' && hit.tag !== 'path' && hit.tag !== 'circle') trace.push([i, hit.tag, hit.cls, Math.round(x), Math.round(y)]);
  }
  const count = (await page.locator('.drawing-toolbar').innerText()).replace(/\s+/g, ' ');
  console.log('BANNER_TEST_COUNT', count, 'OUTSIDE_CLICKS', JSON.stringify(trace));
  await shot(page, '19-blocked-drawing');
  console.log('LOGS', JSON.stringify(report('19', logs), null, 1));
});

async function numeric(page: Page) {
  return page.evaluate(() => {
    const num = (selector: string) => {
      const value = document.querySelector(selector)?.textContent?.replace(/[^0-9.\-]/g, '');
      return value ? Number(value) : null;
    };
    const ledger: Record<string, string> = {};
    for (const row of Array.from(document.querySelectorAll('.metrics-ledger dl > div'))) {
      const key = row.querySelector('dt')?.textContent?.trim() ?? '?';
      ledger[key] = row.querySelector('dd')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    }
    const floorRows = Array.from(document.querySelectorAll('.floor-ledger tbody tr')).map(row => {
      const cells = Array.from(row.querySelectorAll('td')).map(cell => cell.textContent?.replace(/\s+/g, ' ').trim() ?? '');
      return cells;
    });
    const vertices = Array.from(document.querySelectorAll('input[aria-label^="Vertex"]')).map(input => Number((input as HTMLInputElement).value));
    const points: number[][] = [];
    for (let i = 0; i < vertices.length; i += 2) points.push([vertices[i]!, vertices[i + 1]!]);
    return {
      plotArea: num('.plot-metrics strong'),
      gfa: num('.metrics-ledger .gfa-total strong'),
      ledger,
      floorRows,
      points,
      floorTotal: num('.floor-ledger tfoot td'),
      status: document.querySelector('.map-status')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
      error: document.querySelector('.map-error p')?.textContent?.trim() ?? null,
      handles: document.querySelectorAll('.plot-handle').length,
      sliderStoreys: Number((document.querySelector('input[aria-label="Target storeys"]') as HTMLInputElement | null)?.value ?? 0),
      floorLedgerRows: document.querySelectorAll('.floor-ledger tbody tr').length,
    };
  });
}

function shoelaceM2(points: number[][]) {
  if (points.length < 3) return 0;
  const lat0 = points.reduce((s, p) => s + p[1]!, 0) / points.length;
  const lon0 = points.reduce((s, p) => s + p[0]!, 0) / points.length;
  const xy = points.map(([lon, lat]) => [
    (lon! - lon0) * Math.cos((lat0 * Math.PI) / 180) * 111320,
    (lat! - lat0) * 110574,
  ]);
  let sum = 0;
  for (let i = 0; i < xy.length; i += 1) {
    const a = xy[i]!; const b = xy[(i + 1) % xy.length]!;
    sum += a[0]! * b[1]! - b[0]! * a[1]!;
  }
  return Math.abs(sum / 2);
}

function identities(data: Awaited<ReturnType<typeof numeric>>) {
  const parse = (value: string | undefined) => Number((value ?? '').replace(/[^0-9.\-]/g, ''));
  const far = parse((data.ledger['Floor area ratio'] ?? '').split('×')[0]);
  const coverage = parse(data.ledger['Ground coverage']);
  const open = parse(data.ledger['Open space']);
  const osr = parse(data.ledger['Open-space ratio']);
  const measured = shoelaceM2(data.points);
  const floorSum = data.floorRows.reduce((s, row) => s + parse(row[2]), 0);
  return {
    measuredPlotArea: Math.round(measured),
    shownPlotArea: data.plotArea,
    plotAreaErrorPct: data.plotArea ? Math.round(((data.plotArea - measured) / measured) * 10000) / 100 : null,
    far: far, farExpected: data.gfa && data.plotArea ? Math.round((data.gfa / data.plotArea) * 100) / 100 : null,
    open: open, openExpected: data.plotArea && coverage ? data.plotArea - coverage : null,
    osr: osr, osrExpected: data.gfa && open ? Math.round((100 * open / data.gfa) * 10) / 10 : null,
    floorSum: Math.round(floorSum * 10) / 10,
    gfa: data.gfa,
    floorTotal: data.floorTotal,
  };
}

const handleCentre = async (page: Page, index: number) => {
  const box = await page.locator('.plot-handle circle').nth(index).boundingBox();
  if (!box) throw new Error(`handle ${index} missing`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

test.describe('vertices', () => {
  test('06 drag: violent, outside the window, one onto another', async ({ page }) => {
    test.setTimeout(240_000);
    const logs: Log[] = [];
    listen(page, logs);
    page.on('crash', () => console.log('PAGE_CRASH'));
    page.on('close', () => console.log('PAGE_CLOSE'));
    await gotoStudy(page);
    await openPlan(page);
    const start = await numeric(page);
    console.log('START_IDENTITIES', JSON.stringify(identities(start), null, 1));
    await shot(page, '06-plan-start');

    // Violent drag of vertex 1 across the whole plan, then out of the window.
    const box = await planBox(page);
    const first = await handleCentre(page, 0);
    await page.mouse.move(first.x, first.y);
    await page.mouse.down();
    const moveStart = Date.now();
    for (let i = 0; i < 12; i += 1) {
      const at = Date.now();
      const x = box.x + box.width * (0.2 + 0.75 * Math.abs(Math.sin(i * 1.7)));
      const y = box.y + box.height * (0.15 + 0.7 * Math.abs(Math.cos(i * 2.3)));
      await page.mouse.move(x, y);
      console.log('MOVE_MS', i, Date.now() - at);
    }
    console.log('DRAG_TOTAL_MS', Date.now() - moveStart);
    await page.mouse.move(30, 30);
    await page.mouse.move(-200, -200);
    await page.mouse.up();
    await page.waitForTimeout(1800);
    const wild = await numeric(page);
    console.log('WILD', JSON.stringify({ status: wild.status, error: wild.error, ids: identities(wild), handles: wild.handles, points: wild.points }, null, 1));
    await shot(page, '06-after-wild-drag');

    // Drag vertex 1 exactly onto vertex 2.
    if (wild.handles >= 2) {
      const a = await handleCentre(page, 0);
      const b = await handleCentre(page, 1);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      for (let i = 1; i <= 10; i += 1) {
        await page.mouse.move(a.x + ((b.x - a.x) * i) / 10, a.y + ((b.y - a.y) * i) / 10);
      }
      await page.mouse.up();
      await page.waitForTimeout(1500);
      const stacked = await numeric(page);
      console.log('STACKED', JSON.stringify({ status: stacked.status, error: stacked.error, ids: identities(stacked), handles: stacked.handles, points: stacked.points }, null, 1));
      await shot(page, '06-vertex-on-vertex');
    }

    // Rapid alternating drags between two vertices.
    const p0 = await handleCentre(page, 0).catch(() => null);
    const p1 = await handleCentre(page, 1).catch(() => null);
    if (p0 && p1) {
      for (let round = 0; round < 6; round += 1) {
        const from = round % 2 === 0 ? p0 : p1;
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        for (let i = 0; i < 5; i += 1) {
          await page.mouse.move(box.x + box.width * (0.3 + 0.03 * i), box.y + box.height * (0.75 - 0.02 * i));
        }
        await page.mouse.up();
      }
      await page.waitForTimeout(2000);
      const thrashed = await numeric(page);
      console.log('THRASHED', JSON.stringify({ status: thrashed.status, error: thrashed.error, ids: identities(thrashed), handles: thrashed.handles }, null, 1));
      await shot(page, '06-after-vertex-thrash');
    }
    console.log('LOGS', JSON.stringify(report('06', logs), null, 1));
  });
});


const SITE_ID = 'bang-rak-silom';
const KEY = 'sitelens.study.v1';
const RING: [number, number][] = [[100.5284525, 13.7259862], [100.5289747, 13.7261692], [100.5288344, 13.7265521], [100.5283121, 13.7263692]];
const ROAD = { a: [100.5281654, 13.7264018], b: [100.5305539, 13.7272384], widthM: 10.5, name: 'Si Lom Road' };
const study = (over: Record<string, unknown> = {}) => JSON.stringify({
  schemaVersion: 1, siteId: SITE_ID, id: 'preset', plot: RING, road: ROAD,
  program: { use: 'condominium', floorHeightM: 3.2, targetFloors: 7, coverageRatio: 0.6 },
  sideSetbackM: 3, ...over,
});

async function seed(page: Page, payload: string | null, where: 'scoped' | 'bare' | 'both' = 'scoped') {
  await page.evaluate(([value, target]) => {
    localStorage.clear();
    if (value === null) return;
    if (target === 'scoped' || target === 'both') localStorage.setItem('sitelens.study.v1:bang-rak-silom', value);
    if (target === 'bare' || target === 'both') localStorage.setItem('sitelens.study.v1', value);
  }, [payload, where] as [string | null, string]);
}

async function reloadAndRead(page: Page) {
  await page.reload();
  await page.locator('.map-status').filter({ hasText: /Model updated|Study needs attention/ }).waitFor({ timeout: 25_000 }).catch(() => console.log('NO_SETTLE_AFTER_RELOAD'));
  await page.waitForTimeout(700);
  const state = await read(page);
  return state;
}

test.describe('storage', () => {
  test('07 hostile and absurd saved studies', async ({ page }) => {
    test.setTimeout(180_000);
    const logs: Log[] = [];
    listen(page, logs);
    await gotoStudy(page);
    const keys = await page.evaluate(() => Object.keys(localStorage));
    console.log('STORAGE_KEYS', JSON.stringify(keys));

    const cases: { name: string; payload: string; where?: 'scoped' | 'bare' | 'both'; note?: string }[] = [
      { name: 'malformed-json', payload: '{' },
      { name: 'null-literal', payload: 'null' },
      { name: 'array', payload: '[]' },
      { name: 'zero-area-3-points', payload: study({ plot: [[100.529, 13.726], [100.529, 13.726], [100.529, 13.726]] }) },
      { name: 'absurd-program', payload: study({ program: { use: 'condominium', floorHeightM: 4.5, targetFloors: 30, coverageRatio: 0.8 }, sideSetbackM: 10, road: { ...ROAD, widthM: 40 } }) },
      { name: 'huge-ring-65', payload: study({ plot: Array.from({ length: 65 }, (_, i) => [100.528 + 0.0001 * Math.cos(i), 13.726 + 0.0001 * Math.sin(i)]) }) },
      { name: 'outside-bbox', payload: study({ plot: [[100.60, 13.80], [100.601, 13.80], [100.601, 13.801]] }) },
      { name: 'coincident-road', payload: study({ road: { ...ROAD, a: [100.5281654, 13.7264018], b: [100.5281654, 13.7264018] } }) },
      { name: 'infinite-number', payload: study({ program: { use: 'condominium', floorHeightM: 1e999, targetFloors: 7, coverageRatio: 0.6 } }) },
      { name: 'proto-pollution', payload: study({ __proto__: { polluted: true }, program: { use: 'condominium', floorHeightM: 3.2, targetFloors: 7, coverageRatio: 0.6, __proto__: { polluted: true } } }) },
      { name: 'giant-id', payload: study({ id: '../../'.repeat(30) + 'x'.repeat(400) }) },
      { name: 'bare-key-only', payload: study({ program: { use: 'office', floorHeightM: 3.6, targetFloors: 12, coverageRatio: 0.5 } }), where: 'bare' },
      { name: 'oversized-4mb', payload: `"${'x'.repeat(4_000_000)}"` },
    ];

    for (const item of cases) {
      await seed(page, item.payload, item.where ?? 'scoped');
      const state = await reloadAndRead(page);
      const polluted = await page.evaluate(() => ({ polluted: ({} as Record<string, unknown>).polluted ?? null, localKeys: Object.keys(localStorage), storedBytes: (localStorage.getItem('sitelens.study.v1:bang-rak-silom') ?? '').length }));
      console.log('CASE', item.name, JSON.stringify({
        save: state.save, status: state.status, error: state.error, plot: state.plot, gfa: state.gfa,
        vertices: state.vertices, canExport: state.canExport, schemes: state.schemes.length, checkCount: state.checkCount,
        polluted,
      }));
      await shot(page, `07-${item.name}`);
      // Recovery: the product must offer a way back.
      const reset = page.getByRole('button', { name: /Reset this study/ });
      await reset.click({ timeout: 5000 }).catch(error => console.log('RESET_FAIL', item.name, String(error).slice(0, 120)));
      await page.waitForTimeout(1500);
      const after = await read(page);
      console.log('RECOVER', item.name, JSON.stringify({ plot: after.plot, status: after.status, error: after.error, canExport: after.canExport }));
      await shot(page, `07-${item.name}-recovered`);
    }
    console.log('LOGS', JSON.stringify(report('07', logs), null, 1));
  });

  test('08 reload and history at each stage', async ({ page }) => {
    test.setTimeout(150_000);
    const logs: Log[] = [];
    listen(page, logs);
    await gotoStudy(page);
    const storeys = page.locator('input[aria-label="Target storeys"]');
    await storeys.focus();

    // Change and reload inside the 400 ms save window.
    const before = await read(page);
    await page.keyboard.press('End');
    await page.reload();
    await page.locator('.map-status').filter({ hasText: /Model updated|Study needs attention/ }).waitFor();
    await page.waitForTimeout(900);
    const instant = await read(page);
    console.log('RELOAD_IN_SAVE_WINDOW', JSON.stringify({ before: before.sliders.find(s => s.label === 'Target storeys')?.value, requested: 30, restored: instant.sliders.find(s => s.label === 'Target storeys')?.value, gfa: instant.gfa, save: instant.save }));
    await shot(page, '08-reload-in-save-window');

    // Change, wait for the save, reload.
    await storeys.focus();
    await page.keyboard.press('End');
    await page.locator('.save-state').filter({ hasText: 'Saved on this device' }).waitFor();
    await page.reload();
    await page.locator('.map-status').filter({ hasText: /Model updated|Study needs attention/ }).waitFor();
    await page.waitForTimeout(900);
    const saved = await read(page);
    console.log('RELOAD_AFTER_SAVE', JSON.stringify({ storeys: saved.sliders.find(s => s.label === 'Target storeys')?.value, gfa: saved.gfa, save: saved.save }));

    // Reload while the status says Recalculating.
    await storeys.focus();
    await page.keyboard.press('Home');
    await page.reload();
    await page.locator('.map-status').filter({ hasText: /Model updated|Study needs attention/ }).waitFor();
    await page.waitForTimeout(900);
    console.log('RELOAD_WHILE_PENDING', JSON.stringify({ storeys: (await read(page)).sliders.find(s => s.label === 'Target storeys')?.value }));

    // Scheme selection, reload, does the selected concept survive?
    const second = page.locator('.scheme-choice').nth(1);
    await second.click();
    await page.waitForTimeout(400);
    const selected = await read(page);
    await page.reload();
    await page.locator('.map-status').filter({ hasText: /Model updated|Study needs attention/ }).waitFor();
    await page.waitForTimeout(900);
    const afterScheme = await read(page);
    console.log('SCHEME_RELOAD', JSON.stringify({ before: selected.heading, after: afterScheme.heading, activeAfter: afterScheme.schemes.map(s => s.active) }));

    // History: brand hash link, back, forward.
    await page.locator('.brand').click();
    await page.waitForTimeout(400);
    console.log('AFTER_HASH', JSON.stringify({ url: page.url(), status: (await read(page)).status }));
    await page.goBack();
    await page.waitForTimeout(600);
    const afterBack = await read(page).catch(() => null);
    console.log('AFTER_BACK', JSON.stringify({ url: page.url(), status: afterBack?.status ?? null, gfa: afterBack?.gfa ?? null }));
    await page.goForward();
    await page.waitForTimeout(600);
    const afterForward = await read(page).catch(() => null);
    console.log('AFTER_FORWARD', JSON.stringify({ url: page.url(), status: afterForward?.status ?? null, gfa: afterForward?.gfa ?? null }));
    await shot(page, '08-after-history');

    // Back twice: does the app survive leaving the document?
    await page.goBack();
    await page.waitForTimeout(500);
    await page.goBack().catch(() => {});
    await page.waitForTimeout(500);
    console.log('AFTER_DEEP_BACK', JSON.stringify({ url: page.url() }));
    await page.goForward().catch(() => {});
    await page.waitForTimeout(800);
    const returned = await read(page).catch(() => null);
    console.log('AFTER_DEEP_FORWARD', JSON.stringify({ url: page.url(), status: returned?.status ?? null, gfa: returned?.gfa ?? null, plot: returned?.plot ?? null }));
    await shot(page, '08-after-deep-history');
    console.log('LOGS', JSON.stringify(report('08', logs), null, 1));
  });

  test('09 two tabs at once', async ({ page, context }) => {
    test.setTimeout(240_000);
    const logs: Log[] = [];
    listen(page, logs);
    await gotoStudy(page);
    const other = await context.newPage();
    listen(other, logs);
    await other.goto('/');
    await other.locator('.map-status').filter({ hasText: /Model updated|Study needs attention/ }).waitFor();
    await other.waitForTimeout(900);
    await other.getByRole('button', { name: 'Plan', exact: true }).click();
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
    console.log('BOTH_TABS_OPEN', Date.now());
    const second = page.locator('.scheme-choice').nth(1);
    await second.click();
    const storeysA = page.locator('input[aria-label="Target storeys"]');
    await storeysA.focus();
    await page.keyboard.press('End');
    await page.locator('.save-state').filter({ hasText: 'Saved on this device' }).waitFor();
    const a = await read(page);
    const b = await other.evaluate(() => ({
      storeys: (document.querySelector('input[aria-label="Target storeys"]') as HTMLInputElement | null)?.value ?? null,
      active: Array.from(document.querySelectorAll('.scheme-choice')).map(el => el.getAttribute('aria-pressed')),
      status: document.querySelector('.map-status')?.textContent?.trim() ?? null,
    }));
    console.log('TWO_TABS', JSON.stringify({ tabA: { storeys: a.sliders.find(s => s.label === 'Target storeys')?.value, active: a.schemes.map(s => s.active) }, tabB: b }));
    // Tab B reloads and picks up tab A's saved state.
    await other.reload();
    await other.locator('.map-status').filter({ hasText: /Model updated|Study needs attention/ }).waitFor();
    await other.waitForTimeout(900);
    const b2 = await other.evaluate(() => ({
      storeys: (document.querySelector('input[aria-label="Target storeys"]') as HTMLInputElement | null)?.value ?? null,
      save: document.querySelector('.save-state')?.textContent?.trim() ?? null,
      gfa: document.querySelector('.metrics-ledger .gfa-total strong')?.textContent?.trim() ?? null,
    }));
    console.log('TAB_B_RELOADED', JSON.stringify(b2));
    // Tab A saves its own state again and tab B changes too; last writer wins silently.
    await other.getByRole('button', { name: 'Condominium', exact: true }).click();
    await storeysA.focus();
    await page.keyboard.press('Home');
    await page.locator('.save-state').filter({ hasText: 'Saved on this device' }).waitFor();
    await other.reload();
    await other.locator('.map-status').filter({ hasText: /Model updated|Study needs attention/ }).waitFor();
    await other.waitForTimeout(900);
    console.log('LAST_WRITER', JSON.stringify({ tabBAfterReload: await other.evaluate(() => ({ storeys: (document.querySelector('input[aria-label="Target storeys"]') as HTMLInputElement | null)?.value ?? null, use: Array.from(document.querySelectorAll('.type-options button')).map(b => b.getAttribute('aria-pressed')) })) }));
    await shot(page, '09-tab-a');
    await other.screenshot({ path: `${DIR}/09-tab-b.png` });
    await other.close();
    console.log('LOGS', JSON.stringify(report('09', logs), null, 1));
  });
});

test.describe('restore-message', () => {
  test('10 restore failure is announced or silent', async ({ page }) => {
    test.setTimeout(90_000);
    const logs: Log[] = [];
    listen(page, logs);
    await page.addInitScript(() => {
      const w = window as unknown as { __saveLog: { t: number; text: string }[] };
      w.__saveLog = [];
      const start = () => {
        const target = document.querySelector('.save-state');
        if (!target) { requestAnimationFrame(start); return; }
        const push = () => {
          const text = target.textContent?.trim() ?? '';
          if (!w.__saveLog.length || w.__saveLog[w.__saveLog.length - 1]!.text !== text) {
            w.__saveLog.push({ t: Math.round(performance.now()), text });
          }
        };
        push();
        new MutationObserver(push).observe(target, { subtree: true, childList: true, characterData: true });
      };
      requestAnimationFrame(start);
    });
    await gotoStudy(page);
    await seed(page, '{');
    await page.reload();
    await page.waitForTimeout(1400);
    const log = await page.evaluate(() => (window as unknown as { __saveLog: { t: number; text: string }[] }).__saveLog);
    console.log('SAVE_STATE_LOG', JSON.stringify(log));
    const stored = await page.evaluate(() => localStorage.getItem('sitelens.study.v1:bang-rak-silom'));
    console.log('STORED_AFTER_FAILED_RESTORE', (stored ?? '').slice(0, 200), 'bytes', (stored ?? '').length);
    await shot(page, '10-failed-restore-header');

    // A parseable but invalid study persists across reloads and is re-saved.
    await seed(page, study({ plot: [[100.529, 13.726], [100.529, 13.726], [100.529, 13.726]] }));
    for (const round of [1, 2]) {
      await page.reload();
      await page.locator('.map-status').filter({ hasText: /Model updated|Study needs attention/ }).waitFor();
      await page.waitForTimeout(900);
      const state = await read(page);
      const saved = await page.evaluate(() => localStorage.getItem('sitelens.study.v1:bang-rak-silom'));
      console.log('INVALID_RESTORE_ROUND', round, JSON.stringify({ status: state.status, error: state.error?.slice(0, 80), save: state.save, savedPlotPoints: JSON.parse(saved ?? '{}').plot?.length ?? null, savedArea: JSON.parse(saved ?? '{}').plot?.[0] ?? null }));
      await shot(page, `10-invalid-restore-round-${round}`);
      const logAgain = await page.evaluate(() => (window as unknown as { __saveLog: { t: number; text: string }[] }).__saveLog);
      console.log('SAVE_STATE_LOG_ROUND', round, JSON.stringify(logAgain.slice(-4)));
      await page.evaluate(() => { (window as unknown as { __saveLog: { t: number; text: string }[] }).__saveLog.length = 0; });
    }
    console.log('LOGS', JSON.stringify(report('10', logs), null, 1));
  });
});

async function grabExport(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15_000 }),
    page.getByRole('button', { name: 'Export JSON' }).click(),
  ]);
  const path = await download.path();
  const json = JSON.parse(readFileSync(path!, 'utf8'));
  return { name: download.suggestedFilename(), json };
}

test.describe('export', () => {
  test('11 export repeated and during recalculation', async ({ page }) => {
    test.setTimeout(150_000);
    const logs: Log[] = [];
    listen(page, logs);
    await gotoStudy(page);
    await openPlan(page);
    const onScreen = await numeric(page);
    const first = await grabExport(page);
    console.log('EXPORT_NAME', first.name);
    console.log('EXPORT_VS_SCREEN', JSON.stringify({
      screenPlotArea: onScreen.plotArea,
      exportPlotArea: first.json.assessment.plotAreaM2,
      screenGfa: onScreen.gfa,
      exportSchemeGfa: first.json.assessment.schemes.map((s: { name: string; metrics: { grossFloorAreaM2: number } }) => [s.name, Math.round(s.metrics.grossFloorAreaM2)]),
      screenHeading: (await read(page)).heading,
      exportStoreys: first.json.scenario.program.targetFloors,
      exportPlotPoints: first.json.scenario.plot.length,
      screenVertexInputs: onScreen.points.length,
      exportVerdict: first.json.assessment.verdict,
    }, null, 1));

    // Export while the study is being recalculated.
    const storeys = page.locator('input[aria-label="Target storeys"]');
    await storeys.focus();
    await page.keyboard.press('End');
    const duringState = await read(page);
    console.log('DURING_RECALC', JSON.stringify({ status: duringState.status, canExport: duringState.canExport, gfa: duringState.gfa }));
    const disabled = await page.getByRole('button', { name: 'Export JSON' }).isDisabled();
    console.log('EXPORT_DISABLED_DURING_RECALC', disabled);
    // Force the click anyway (a person can press it as it disables).
    const clicked = await page.getByRole('button', { name: 'Export JSON' }).click({ force: true, timeout: 2000 }).then(() => 'clicked').catch(error => `blocked: ${String(error).slice(0, 80)}`);
    console.log('FORCED_EXPORT_DURING_RECALC', clicked);
    const downloads = await page.waitForEvent('download', { timeout: 1500 }).then(() => 'DOWNLOADED').catch(() => 'no-download');
    console.log('EXPORT_DURING_RECALC_RESULT', downloads);

    await settle(page);
    const atThirty = await grabExport(page);
    console.log('EXPORT_AT_30', JSON.stringify({
      name: atThirty.name,
      storeys: atThirty.json.scenario.program.targetFloors,
      screenStoreys: (await read(page)).sliders.find(s => s.label === 'Target storeys')?.value,
      gfa: Math.round(atThirty.json.assessment.schemes[0].metrics.grossFloorAreaM2),
      screenGfa: (await read(page)).gfa,
      floors: atThirty.json.assessment.schemes[0].metrics.floors,
      heightM: atThirty.json.assessment.schemes[0].metrics.heightM,
    }));

    // Ten exports as fast as the button takes them, mid-recalculation.
    await storeys.focus();
    await page.keyboard.press('Home');
    const burst: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const outcome = await Promise.race([
        grabExport(page).then(result => `ok:${Math.round(result.json.assessment?.schemes?.[0]?.metrics?.grossFloorAreaM2 ?? -1)}`).catch(error => `err:${String(error).slice(0, 60)}`),
        page.waitForTimeout(60).then(() => 'timeout'),
      ]);
      burst.push(outcome);
      await page.keyboard.press('End');
      await page.keyboard.press('Home');
    }
    console.log('EXPORT_BURST', JSON.stringify(burst));
    await page.waitForTimeout(1500);
    const final = await read(page);
    const finalExport = await grabExport(page);
    console.log('EXPORT_FINAL_MATCH', JSON.stringify({
      screenGfa: final.gfa,
      exportGfa: Math.round(finalExport.json.assessment.schemes[0].metrics.grossFloorAreaM2),
      screenStoreys: final.sliders.find(s => s.label === 'Target storeys')?.value,
      exportStoreys: finalExport.json.scenario.program.targetFloors,
      screenPlot: final.plotArea,
      exportPlot: Math.round(finalExport.json.assessment.plotAreaM2),
      exportWarnings: finalExport.json.assessment.warnings?.length ?? null,
    }));
    await shot(page, '11-after-export-burst');
    console.log('LOGS', JSON.stringify(report('11', logs), null, 1));
  });
});

async function walker(page: Page) {
  return page.evaluate(() => {
    const marker = document.querySelector('.mini-map-walker');
    const transform = marker?.getAttribute('transform') ?? null;
    return {
      transform,
      street: document.querySelector('.street-hud strong')?.textContent?.trim() ?? null,
      scene: document.querySelector('.scene-surface')?.getAttribute('data-scene-state') ?? null,
      canvas: document.querySelectorAll('canvas').length,
      storeys: (document.querySelector('input[aria-label="Target storeys"]') as HTMLInputElement | null)?.value ?? null,
      focused: (document.activeElement as HTMLElement | null)?.getAttribute('aria-label') ?? (document.activeElement as HTMLElement | null)?.tagName ?? null,
      status: document.querySelector('.map-status')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
    };
  });
}

test.describe('street', () => {
  test('12 walk far, dead ends, view switches, slider focus', async ({ page }) => {
    test.setTimeout(180_000);
    const logs: Log[] = [];
    listen(page, logs);
    page.on('crash', () => console.log('PAGE_CRASH'));
    await gotoStudy(page);
    await page.getByRole('button', { name: 'Street', exact: true }).click();
    await page.waitForTimeout(2500);
    const start = await walker(page);
    console.log('STREET_START', JSON.stringify(start));
    console.log('STREET_HAS_NAN', /NaN|undefined/.test(start.transform ?? ''), start.transform);
    await shot(page, '12-street-start');

    // Hold the forward key down for three seconds.
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(3000);
    await page.keyboard.up('ArrowUp');
    await page.waitForTimeout(700);
    const held = await walker(page);
    console.log('STREET_HELD', JSON.stringify(held));
    await shot(page, '12-street-after-hold');

    // Spam turns and strafes with stride.
    await page.keyboard.down('Shift');
    for (let i = 0; i < 40; i += 1) {
      await page.keyboard.press(i % 3 === 0 ? 'ArrowLeft' : i % 3 === 1 ? 'w' : 'ArrowUp');
    }
    await page.keyboard.up('Shift');
    await page.waitForTimeout(600);
    const spammed = await walker(page);
    console.log('STREET_SPAMMED', JSON.stringify(spammed));
    console.log('STREET_SPAM_NAN', /NaN/.test(spammed.transform ?? ''));
    await shot(page, '12-street-spammed');

    // Walk backwards far, into the network edge.
    for (let i = 0; i < 60; i += 1) await page.keyboard.press('s');
    await page.waitForTimeout(600);
    const backwards = await walker(page);
    console.log('STREET_BACKWARDS', JSON.stringify(backwards));
    console.log('STREET_BACK_NAN', /NaN/.test(backwards.transform ?? ''));
    await shot(page, '12-street-backwards');

    // Switch away mid-walk and back: does the position survive?
    const beforeSwitch = await walker(page);
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: '3D', exact: true }).click();
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: 'Street', exact: true }).click();
    await page.waitForTimeout(2000);
    const afterSwitch = await walker(page);
    console.log('STREET_AFTER_SWITCH', JSON.stringify({ before: beforeSwitch.transform, after: afterSwitch.transform, street: afterSwitch.street }));
    await shot(page, '12-street-after-switch');

    // Click a slider (a real click on the range track), then keep walking with keys.
    const storeys = page.locator('input[aria-label="Target storeys"]');
    const box = await storeys.boundingBox();
    const walkedBeforeSlider = await walker(page);
    if (box) await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.waitForTimeout(1200);
    const afterSliderClick = await walker(page);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(900);
    const afterSliderKeys = await walker(page);
    console.log('SLIDER_FOCUS_WALK', JSON.stringify({
      walkedBefore: walkedBeforeSlider.transform,
      afterClick: { transform: afterSliderClick.transform, storeys: afterSliderClick.storeys, focused: afterSliderClick.focused },
      afterKeys: { transform: afterSliderKeys.transform, storeys: afterSliderKeys.storeys, focused: afterSliderKeys.focused, street: afterSliderKeys.street },
      movedByKeys: walkedBeforeSlider.transform !== afterSliderKeys.transform,
    }, null, 1));
    await shot(page, '12-street-slider-focus');
    console.log('LOGS', JSON.stringify(report('12', logs), null, 1));
  });
});

test.describe('stress', () => {
  test('13 three hundred walking steps and a study change mid-walk', async ({ page }) => {
    test.setTimeout(180_000);
    const logs: Log[] = [];
    listen(page, logs);
    await gotoStudy(page);
    await page.getByRole('button', { name: 'Street', exact: true }).click();
    await page.waitForTimeout(2200);
    const start = await walker(page);
    const positions: string[] = [];
    for (let i = 0; i < 300; i += 1) {
      await page.keyboard.press(i % 25 === 0 ? 'ArrowRight' : 'ArrowUp');
      if (i % 50 === 0) positions.push((await walker(page)).transform ?? 'null');
    }
    const far = await walker(page);
    console.log('WALK_300', JSON.stringify({ start: start.transform, samples: positions, end: far.transform, street: far.street, nan: /NaN/.test(far.transform ?? '') }));
    await shot(page, '13-after-300-steps');

    // Change the study from street mode without touching a slider: Office.
    await page.getByRole('button', { name: 'Office', exact: true }).click();
    await page.waitForTimeout(2500);
    const afterOffice = await walker(page);
    console.log('WALK_AFTER_OFFICE', JSON.stringify({ before: far.transform, after: afterOffice.transform, start: start.transform, street: afterOffice.street, status: afterOffice.status }));
    await shot(page, '13-after-office-change');
    console.log('LOGS', JSON.stringify(report('13', logs), null, 1));
  });

  test('14 window extremes and reload', async ({ page }) => {
    test.setTimeout(180_000);
    const logs: Log[] = [];
    listen(page, logs);
    await gotoStudy(page);

    const measure = async (label: string) => {
      const metrics = await page.evaluate(() => {
        const de = document.documentElement;
        const box = (selector: string) => {
          const el = document.querySelector(selector);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
        };
        return {
          innerWidth: window.innerWidth,
          scrollWidth: de.scrollWidth,
          overflowX: de.scrollWidth > de.clientWidth,
          bodyScrollHeight: document.body.scrollHeight,
          map: box('.map-pane'),
          svg: box('.plan-view > svg[role="img"]'),
          canvas: box('.canvas-container canvas'),
          exportButton: box('.export-button'),
          exportVisible: !!document.querySelector('.export-button')?.getBoundingClientRect().width,
          inputs: box('.inputs-pane'),
          audit: box('.audit-pane'),
          mapStatus: document.querySelector('.map-status')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
          canvasCount: document.querySelectorAll('canvas').length,
          horizontalOverflow: document.querySelectorAll('*').length,
        };
      });
      console.log('WINDOW', label, JSON.stringify(metrics));
      await shot(page, `14-${label}`);
      return metrics;
    };

    await page.setViewportSize({ width: 320, height: 700 });
    await page.waitForTimeout(900);
    const narrow = await measure('320');
    await page.reload();
    await page.locator('.map-status').filter({ hasText: /Model updated|Study needs attention/ }).waitFor();
    await page.waitForTimeout(900);
    await measure('320-reload');

    await page.setViewportSize({ width: 4000, height: 1400 });
    await page.waitForTimeout(900);
    await measure('4000');
    await page.reload();
    await page.locator('.map-status').filter({ hasText: /Model updated|Study needs attention/ }).waitFor();
    await page.waitForTimeout(900);
    await measure('4000-reload');

    // Rapid resize between the two.
    for (let i = 0; i < 10; i += 1) {
      await page.setViewportSize({ width: 320, height: 700 });
      await page.setViewportSize({ width: 4000, height: 1400 });
    }
    await page.waitForTimeout(1500);
    const thrashed = await measure('resize-thrash');
    console.log('RESIZE_THRASH_OK', JSON.stringify({ status: thrashed.mapStatus, canvas: thrashed.canvasCount }));
    console.log('LOGS', JSON.stringify(report('14', logs), null, 1));
    expect(narrow.canvasCount).toBeGreaterThan(0);
  });

  test('15 target storeys thirty versus seven', async ({ page }) => {
    test.setTimeout(120_000);
    const logs: Log[] = [];
    listen(page, logs);
    await gotoStudy(page);
    const storeys = page.locator('input[aria-label="Target storeys"]');
    await storeys.focus();
    await page.keyboard.press('End');
    await settle(page);
    const state = await read(page);
    const findings = await page.evaluate(() => Array.from(document.querySelectorAll('.finding')).map(el => ({
      summary: el.querySelector('summary')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      detail: el.querySelector('.finding-detail p')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    })));
    console.log('AT_THIRTY', JSON.stringify({ gfa: state.gfa, schemes: state.schemes.map(s => s.text), checkCount: state.checkCount, findings }, null, 1));
    await shot(page, '15-target-thirty');
    // Compare with seven.
    await storeys.focus();
    await page.keyboard.press('Home');
    for (let i = 0; i < 6; i += 1) await page.keyboard.press('ArrowUp');
    await settle(page);
    const seven = await read(page);
    console.log('AT_SEVEN', JSON.stringify({ gfa: seven.gfa, schemes: seven.schemes.map(s => s.text), checkCount: seven.checkCount }));
    await shot(page, '15-target-seven');
    console.log('LOGS', JSON.stringify(report('15', logs), null, 1));
  });
});

test.describe('numbers', () => {
  test('16 the extra-large GFA number against the ledger', async ({ page }) => {
    test.setTimeout(120_000);
    const logs: Log[] = [];
    listen(page, logs);
    await gotoStudy(page);
    const storeys = page.locator('input[aria-label="Target storeys"]');
    await storeys.focus();
    await page.keyboard.press('End');
    await settle(page);
    const active = await read(page);
    const extra = await page.locator('.finding').filter({ hasText: 'Extra-large building coverage' }).innerText().catch(() => null);
    console.log('SCREEN_EXTRA', JSON.stringify(extra));
    console.log('SCREEN_LEDGER', JSON.stringify({ heading: active.heading, gfa: active.gfa, ledger: active.ledger, schemeCards: active.schemes.map(s => s.text) }));
    const exported = await grabExport(page);
    const json = exported.json;
    const envelopePlates: number[] = (json.assessment.envelope ?? []).map((plate: { areaM2: number }) => plate.areaM2);
    console.log('EXPORT_NUMBERS', JSON.stringify({
      schemeGfa: json.assessment.schemes.map((s: { name: string; metrics: { grossFloorAreaM2: number } }) => [s.name, Math.round(s.metrics.grossFloorAreaM2)]),
      envelopePlates: envelopePlates.length,
      envelopeGfa: Math.round(envelopePlates.reduce((sum, area) => sum + area, 0)),
      maxGfaM2: Math.round(json.assessment.maxGfaM2 ?? -1),
      extraLargeFinding: (json.assessment.findings ?? []).filter((f: { id: string }) => /extra-large/.test(f.id)).map((f: { id: string; measured: number; unit: string; explanation: string }) => [f.id, f.measured, f.unit, f.explanation.slice(0, 120)]),
      schemeFindings: json.assessment.schemes.map((s: { name: string; findings: { id: string; measured: number }[] }) => [s.name, s.findings.filter(f => /extra-large/.test(f.id)).map(f => [f.id, f.measured])]),
    }, null, 1));
    await shot(page, '16-extra-large-number-30');
    console.log('LOGS', JSON.stringify(report('16', logs), null, 1));
  });

  test('17 three hundred and twenty pixels: plan, drawing controls, banner', async ({ page }) => {
    test.setTimeout(120_000);
    const logs: Log[] = [];
    listen(page, logs);
    await page.setViewportSize({ width: 320, height: 700 });
    await gotoStudy(page);
    const top = await page.locator('.map-pane').boundingBox();
    console.log('MAP_AT_TOP_320', JSON.stringify(top));
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
    await page.waitForTimeout(600);
    await shot(page, '17-plan-320');
    // A user scrolls down to the Draw button, presses it, then scrolls back to the map.
    await page.getByRole('button', { name: 'Draw a new boundary' }).click();
    await page.waitForTimeout(400);
    const afterButton = await page.evaluate(() => ({ scrollY: Math.round(window.scrollY), map: document.querySelector('.map-pane')?.getBoundingClientRect().top ?? null }));
    console.log('AFTER_DRAW_BUTTON_SCROLL', JSON.stringify(afterButton));
    await page.mouse.move(160, 300);
    await page.mouse.wheel(0, -2000);
    await page.waitForTimeout(600);
    const scrolled = await page.evaluate(() => ({ scrollY: Math.round(window.scrollY), map: document.querySelector('.map-pane')?.getBoundingClientRect().top ?? null }));
    console.log('AFTER_USER_SCROLL_BACK', JSON.stringify(scrolled));
    const plan = await page.locator('.plan-view > svg[role="img"]').boundingBox();
    const toolbar = await page.locator('.drawing-toolbar').boundingBox();
    console.log('PLAN_320', JSON.stringify(plan));
    console.log('TOOLBAR_320', JSON.stringify(toolbar), JSON.stringify(await page.locator('.drawing-toolbar').innerText().catch(() => null)));
    const finishBox = await page.locator('.drawing-toolbar').getByRole('button', { name: 'Finish' }).boundingBox().catch(() => null);
    console.log('FINISH_320', JSON.stringify(finishBox), 'visible', finishBox ? finishBox.y >= 0 && finishBox.y + finishBox.height <= 700 : null);
    await shot(page, '17-drawing-320');
    if (plan) {
      for (const [nx, ny] of [[0.35, 0.4], [0.65, 0.42], [0.62, 0.62]] as [number, number][]) {
        await page.mouse.click(plan.x + plan.width * nx, plan.y + plan.height * ny);
      }
      const draft = await read(page);
      console.log('DRAFT_320', JSON.stringify({ toolbar: draft.toolbar }));
      await shot(page, '17-draft-320');
      const finished = await page.locator('.drawing-toolbar').getByRole('button', { name: 'Finish' }).click({ timeout: 4000 }).then(() => 'clicked').catch(error => `blocked ${String(error).slice(0, 90)}`);
      console.log('FINISH_320_RESULT', finished);
      await page.waitForTimeout(1600);
      const after = await read(page);
      console.log('AFTER_FINISH_320', JSON.stringify({ plot: after.plot, status: after.status, error: after.error, gfa: after.gfa }));
      await shot(page, '17-after-finish-320');
    }
    // Invalid boundary at 320: how much of the map does the error panel take?
    await page.getByRole('button', { name: 'Draw a new boundary' }).click();
    await page.mouse.move(160, 300);
    await page.mouse.wheel(0, -2000);
    await page.waitForTimeout(500);
    const plan2 = await page.locator('.plan-view > svg[role="img"]').boundingBox();
    if (plan2) {
      for (const [nx, ny] of [[0.3, 0.35], [0.7, 0.6], [0.7, 0.35], [0.3, 0.6]] as [number, number][]) {
        await page.mouse.click(plan2.x + plan2.width * nx, plan2.y + plan2.height * ny);
      }
      await page.locator('.drawing-toolbar').getByRole('button', { name: 'Finish' }).click({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(1600);
      const banner = await page.locator('.map-error').boundingBox().catch(() => null);
      const mapBox = await page.locator('.map-pane').boundingBox();
      console.log('BANNER_320', JSON.stringify(banner), 'map', JSON.stringify(mapBox), 'shareOfMap', banner && mapBox ? Math.round((banner.height / mapBox.height) * 100) + '%' : null);
      await shot(page, '17-bowtie-320');
      const state = await read(page);
      console.log('AT_320_INVALID', JSON.stringify({ status: state.status, error: state.error?.slice(0, 80), canExport: state.canExport, toolbar: state.toolbar, drawing: state.drawing }));
    }
    console.log('LOGS', JSON.stringify(report('17', logs), null, 1));
  });
});

test.describe('selects', () => {
  test('18 hammer the example geometry and facing road selects', async ({ page }) => {
    test.setTimeout(120_000);
    const logs: Log[] = [];
    listen(page, logs);
    await gotoStudy(page);
    const geometry = page.locator('select[aria-label="Example geometry"]');
    const options = await geometry.locator('option').evaluateAll(nodes => nodes.map(node => (node as HTMLOptionElement).value));
    console.log('GEOMETRY_OPTIONS', JSON.stringify(options));
    // Slow reference for each preset.
    const reference: Record<string, string> = {};
    for (const value of options.filter(Boolean)) {
      await geometry.selectOption(value);
      await settle(page);
      reference[value] = (await read(page)).plot ?? 'null';
    }
    console.log('GEOMETRY_REFERENCE', JSON.stringify(reference));

    // Hammer between presets.
    for (let i = 0; i < 12; i += 1) {
      await geometry.selectOption(options[(i % (options.length - 1)) + 1]!);
    }
    const last = options[options.length - 1]!;
    await geometry.selectOption(last);
    await settle(page);
    const afterGeometry = await read(page);
    const geometryValue = await geometry.inputValue();
    console.log('GEOMETRY_HAMMER', JSON.stringify({ selectValue: geometryValue, last, plot: afterGeometry.plot, reference: reference[last], status: afterGeometry.status, error: afterGeometry.error }));
    await shot(page, '18-geometry-hammer');

    // Facing road select: choose ten different roads as fast as possible.
    const road = page.locator('select[aria-label="Facing road segment"]');
    const roadOptions = await road.locator('option').evaluateAll(nodes => nodes.map(node => ({ value: (node as HTMLOptionElement).value, text: (node as HTMLOptionElement).textContent ?? '' })));
    console.log('ROAD_OPTIONS', JSON.stringify(roadOptions.slice(0, 10)), 'count', roadOptions.length);
    const picks = roadOptions.filter(option => option.value !== 'current').slice(0, 10);
    for (const pick of picks) await road.selectOption(pick.value);
    const finalPick = picks[picks.length - 1]!;
    await road.selectOption(finalPick.value);
    await settle(page);
    const afterRoad = await read(page);
    const roadText = await road.locator('option[value="current"]').textContent();
    console.log('ROAD_HAMMER', JSON.stringify({ finalPick: finalPick.text, shownCurrent: roadText?.trim(), status: afterRoad.status, error: afterRoad.error?.slice(0, 120), plot: afterRoad.plot, gfa: afterRoad.gfa }));
    await shot(page, '18-road-hammer');

    // Change the road width while the road is selected, then reload.
    const width = page.locator('input[aria-label="Road reserve width"]');
    await width.focus();
    await page.keyboard.press('End');
    await settle(page);
    const wide = await read(page);
    console.log('ROAD_WIDE', JSON.stringify({ gfa: wide.gfa, ledger: wide.ledger, roadShown: (await road.locator('option[value="current"]').textContent())?.trim(), width: wide.sliders.find(s => s.label === 'Road reserve width')?.value }));
    await shot(page, '18-road-wide');
    console.log('LOGS', JSON.stringify(report('18', logs), null, 1));
  });
});

test.describe('vertex-onto-vertex', () => {
  test('20 drag one vertex exactly onto the next', async ({ page }) => {
    test.setTimeout(90_000);
    const logs: Log[] = [];
    listen(page, logs);
    await gotoStudy(page);
    await openPlan(page);
    const before = await numeric(page);
    const a = await handleCentre(page, 0);
    const b = await handleCentre(page, 1);
    console.log('HANDLES', JSON.stringify({ a, b, points: before.points }));
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i += 1) await page.mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8);
    await page.mouse.up();
    await page.waitForTimeout(1800);
    const after = await numeric(page);
    const handles = await page.locator('.plot-handle').count();
    console.log('STACKED_VERTICES', JSON.stringify({ points: after.points, handles, status: after.status, error: after.error, plotArea: after.plotArea, canExport: (await read(page)).canExport }, null, 1));
    await shot(page, '20-vertex-stacked');
    // Drag it back out of the stack and check recovery.
    const moved = await handleCentre(page, 0);
    await page.mouse.move(moved.x, moved.y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i += 1) await page.mouse.move(moved.x - 60 * (i / 8), moved.y + 40 * (i / 8));
    await page.mouse.up();
    await page.waitForTimeout(1800);
    const recovered = await read(page);
    console.log('DRAGGED_BACK', JSON.stringify({ plot: recovered.plot, status: recovered.status, error: recovered.error, gfa: recovered.gfa, canExport: recovered.canExport }));
    await shot(page, '20-dragged-back');
    console.log('LOGS', JSON.stringify(report('20', logs), null, 1));
  });
});
