/**
 * QA evidence spec — architect persona.
 * Report: docs/review/qa-architect.md
 * Screenshots: test-results/qa/architect/
 *
 * Run:  npx playwright test -c tests/qa architect
 * (playwright.config.ts sets testDir ./tests/e2e, so the directory is passed as config)
 * The last test copies /tmp/qa-arch into test-results/qa/architect, because Playwright
 * empties test-results/ at the start of every run and other agents clear it too.
 *
 * Rules for this spec: click, type, press and drag only. page.evaluate reads DOM state only.
 * Every test is a standalone cold load; the dev server is external and already running.
 */
import { test } from '@playwright/test';
import fs from 'node:fs';

// Playwright empties test-results/ on every run, so capture outside it and publish after the run:
//   mkdir -p test-results/qa/architect && cp /tmp/qa-arch/*.png /tmp/qa-arch/qa-log.md test-results/qa/architect/
const SHOT = '/tmp/qa-arch';
const BASE = 'http://127.0.0.1:5187';
fs.mkdirSync(SHOT, { recursive: true });
test.use({
  viewport: { width: 1366, height: 850 },
  baseURL: BASE,
  launchOptions: { args: ['--enable-unsafe-swiftshader'] },
});
test.setTimeout(600_000);

const notes: string[] = [];
/** Numbers quoted in the report. Kept next to the screenshot that shows them. */
function note(s: string) {
  notes.push(s);
  fs.writeFileSync(`${SHOT}/qa-log.md`, notes.join('\n\n'));
}

async function open(page: any) {
  await page.goto(BASE + '/');
  await page.waitForSelector('canvas');
  await page.waitForTimeout(4500);
}
async function view(page: any, name: '3D' | 'Plan' | 'Street') {
  await page.locator('.view-toggle').getByRole('button', { name, exact: true }).click();
  await page.waitForTimeout(2000);
}
async function storey(page: any, n: number) {
  const s = page.getByRole('slider', { name: 'Target storeys' });
  await s.focus();
  await page.keyboard.press('Home');
  for (let i = 1; i < n; i++) await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(1900);
  return s.inputValue();
}
async function dragC(page: any, dx: number, dy: number) {
  const box = (await page.locator('.canvas-container').boundingBox())!;
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.42;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + dx, cy + dy, { steps: 25 });
  await page.mouse.up();
  await page.waitForTimeout(1300);
}
async function wheel(page: any, dir: number, steps: number) {
  const box = (await page.locator('.canvas-container').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.42);
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, dir);
    await page.waitForTimeout(180);
  }
  await page.waitForTimeout(1200);
}
async function openLedger(page: any) {
  const led = page.locator('details', { hasText: 'Floor area ledger' }).first();
  if (await led.count()) {
    const isOpen = await led.evaluate((d: any) => d.open);
    if (!isOpen) await led.locator('summary').click();
    await page.waitForTimeout(700);
  }
  return page.evaluate(() => {
    const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
    return {
      headline: n((document.querySelector('.gfa-total') as HTMLElement)?.innerText ?? ''),
      rows: [...document.querySelectorAll('.floor-ledger tbody tr')].length,
      total: n((document.querySelector('.floor-ledger tfoot') as HTMLElement)?.innerText ?? ''),
      first: [...document.querySelectorAll('.floor-ledger tbody tr')].slice(0, 1).map((tr) => n((tr as HTMLElement).innerText)),
      last: [...document.querySelectorAll('.floor-ledger tbody tr')].slice(-1).map((tr) => n((tr as HTMLElement).innerText)),
    };
  });
}
const state = (page: any) =>
  page.evaluate(() => {
    const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
    return {
      view: [...document.querySelectorAll('.view-toggle button')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => n(b.innerText)),
      gfa: n((document.querySelector('.gfa-total strong') as HTMLElement)?.innerText ?? ''),
      metrics: n((document.querySelector('.metrics-ledger') as HTMLElement)?.innerText ?? ''),
      plot: n((document.querySelector('.plot-metrics') as HTMLElement)?.innerText ?? ''),
      caption: n((document.querySelector('.map-caption') as HTMLElement)?.innerText ?? ''),
      checklist: n((document.querySelector('.checklist-heading') as HTMLElement)?.innerText ?? ''),
      schemes: [...document.querySelectorAll('.scheme-choice')].map((b) => n((b as HTMLElement).innerText) + (b.className.includes('active') ? ' [ACTIVE]' : '')),
      checks: [...document.querySelectorAll('.finding')].map((d) => n((d as HTMLElement).innerText)),
    };
  });

/** Plan geometry: 1 SVG unit = 1 m. Report §0, §3.1. */
async function planStudyShapes(page: any, tag: string) {
  const svg = await page.evaluate(() => (document.querySelector('.canvas-container svg') as SVGSVGElement)?.outerHTML ?? '');
  fs.writeFileSync(`${SHOT}/plan-${tag}.svg`, svg);
  const shapes = await page.evaluate(() => {
    const svgEl = document.querySelector('.canvas-container svg') as SVGSVGElement | null;
    if (!svgEl) return { count: 0, study: [], fills: {} as Record<string, number> };
    const fills: Record<string, number> = {};
    const study: any[] = [];
    svgEl.querySelectorAll('path, polygon').forEach((el) => {
      const fill = (el.getAttribute('fill') || '').toLowerCase();
      fills[fill || 'none'] = (fills[fill || 'none'] ?? 0) + 1;
      if (fill && fill !== '#43535a' && fill !== 'none') study.push({ fill, stroke: el.getAttribute('stroke'), dash: el.getAttribute('stroke-dasharray'), d: el.getAttribute('d') });
    });
    return { count: svgEl.querySelectorAll('path, polygon').length, study, fills };
  });
  const area = (d: string) => {
    const num = (d.match(/-?\d+\.?\d*/g) ?? []).map(Number);
    const p = num.reduce((acc: number[][], v, i) => (i % 2 ? acc : [...acc, [v, num[i + 1]]]), []);
    let s = 0;
    for (let i = 0; i < p.length; i++) s += p[i][0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * p[i][1];
    return Math.abs(s) / 2;
  };
  return { ...shapes, study: shapes.study.map((s: any) => ({ ...s, areaM2: +area(s.d).toFixed(1) })) };
}

test('01 views — 3D, Plan, Street at 7 storeys', async ({ page }) => {
  await open(page);
  await page.screenshot({ path: `${SHOT}/00-full.png` });
  for (const v of ['3D', 'Plan', 'Street'] as const) {
    await view(page, v);
    await page.locator('.canvas-container').screenshot({ path: `${SHOT}/10-view-${v}.png` });
    note(`### 01 ${v}\n${JSON.stringify(await state(page), null, 1)}`);
  }
  await view(page, 'Plan');
  note(`### 01 plan shapes\n${JSON.stringify(await planStudyShapes(page, 'view-Plan'), null, 1)}`);
});

test('02 massing sweep — 1, 7, 20, 30 storeys, both uses', async ({ page }) => {
  await open(page);
  for (const use of ['Condominium', 'Office'] as const) {
    await page.locator('.type-options').getByRole('button', { name: use, exact: true }).click();
    await page.waitForTimeout(1500);
    for (const n of [1, 7, 20, 30]) {
      await storey(page, n);
      await view(page, '3D');
      await page.locator('.canvas-container').screenshot({ path: `${SHOT}/20-3d-${use}-${n}.png` });
      const s3 = await state(page);
      await view(page, 'Plan');
      await page.locator('.canvas-container').screenshot({ path: `${SHOT}/21-plan-${use}-${n}.png` });
      note(`### 02 ${use} ${n} requested\n${JSON.stringify({ gfa: s3.gfa, metrics: s3.metrics, schemes: s3.schemes }, null, 1)}`);
      await view(page, '3D');
    }
  }
});

test('03 tall candidate — 30 requested, scheme 02, full ledger', async ({ page }) => {
  await open(page);
  await storey(page, 30);
  await page.locator('.scheme-choice').nth(1).click();
  await page.waitForTimeout(2600);
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/30-condo30-scheme02-3d.png` });
  note(`### 03 scheme 02 at 30 requested\n${JSON.stringify(await state(page), null, 1)}`);
  const led = await openLedger(page);
  note(`### 03 ledger\n${JSON.stringify(led, null, 1)}`);
  await page.locator('.audit-pane').screenshot({ path: `${SHOT}/32-assessment-ledger-open.png` });
  await view(page, 'Plan');
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/31-condo30-scheme02-plan.png` });
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/33-plan-condo30-scheme02.png` });
  note(`### 03 plan shapes at scheme 02\n${JSON.stringify(await planStudyShapes(page, 'condo30-scheme02'), null, 1)}`);
});

test('04 ledger at 7 floors, then a 30-storey request', async ({ page }) => {
  await open(page);
  const a = await openLedger(page);
  note(`### 04a ledger at 7 floors\n${JSON.stringify(a, null, 1)}`);
  await page.locator('.audit-pane').screenshot({ path: `${SHOT}/A0-ledger-7fl.png` });
  await storey(page, 30);
  const b = await openLedger(page);
  note(`### 04b ledger after asking for 30\n${JSON.stringify(b, null, 1)}`);
  await page.locator('.audit-pane').screenshot({ path: `${SHOT}/A1-ledger-30req.png` });
  await view(page, 'Plan');
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/A2-plan-30req-scheme01.png` });
  await view(page, '3D');
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/A3-3d-30req-scheme01.png` });
  await view(page, 'Street');
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/A4-street-30req-scheme01.png` });
});

test('05 orbit: near-plan, close, context treatment', async ({ page }) => {
  await open(page);
  await dragC(page, 0, -210);
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/60-3d-topdown.png` });
  await wheel(page, -260, 6);
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/61-3d-topdown-zoomed.png` });
  await dragC(page, -10, 260);
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/62-3d-low-close.png` });
});

test('06 near-plan from above, ring of evidence', async ({ page }) => {
  await open(page);
  await dragC(page, 0, 230);
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/80-3d-downdrag.png` });
  await wheel(page, 220, 3);
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/81-3d-downdrag-out.png` });
  await wheel(page, -230, 5);
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/82-3d-downdrag-in.png` });
});

test('07 one floor close view, then seven', async ({ page }) => {
  await open(page);
  await storey(page, 1);
  await dragC(page, 0, 120);
  await wheel(page, -230, 4);
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/B0-1fl-close.png` });
  await storey(page, 7);
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/B2-7fl-close.png` });
});

test('08 presets — courtyard and compact', async ({ page }) => {
  await open(page);
  const sel = page.getByLabel('Example geometry');
  for (const preset of ['Courtyard study', 'Compact site']) {
    await sel.selectOption({ label: preset });
    await page.waitForTimeout(2600);
    note(`### 08 ${preset}\n${JSON.stringify(await state(page), null, 1)}`);
    await view(page, 'Plan');
    await page.locator('.canvas-container').screenshot({ path: `${SHOT}/C0-plan-${preset.replace(/\s+/g, '-')}.png` });
    await view(page, '3D');
    await page.locator('.canvas-container').screenshot({ path: `${SHOT}/C1-3d-${preset.replace(/\s+/g, '-')}.png` });
  }
});

test('09 plan page and sources', async ({ page }) => {
  await open(page);
  await view(page, 'Plan');
  await page.screenshot({ path: `${SHOT}/E0-plan-fullpage.png` });
  await page.locator('.audit-tabs').getByRole('button', { name: 'Sources' }).click();
  await page.waitForTimeout(1500);
  await page.locator('.audit-pane').screenshot({ path: `${SHOT}/E1-sources.png` });
  note(`### 09 sources\n${await page.evaluate(() => (document.querySelector('.audit-pane') as HTMLElement)?.innerText?.replace(/\s+/g, ' ') ?? '')}`);
});

test('10 street — enter, walk, drag, turn', async ({ page }) => {
  await open(page);
  await view(page, 'Street');
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/G0-street-base.png` });
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/D0-street-enter.png` });
  note(`### 10 street entry\n${JSON.stringify(await state(page), null, 1)}`);
  const box = (await page.locator('.canvas-container').boundingBox())!;
  // horizontal drag: nothing happens (compare md5 with G0)
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.5, { steps: 24 });
  await page.mouse.up();
  await page.waitForTimeout(1200);
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/F0-street-yaw-drag.png` });
  // vertical drag: nothing happens
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.15, { steps: 24 });
  await page.mouse.up();
  await page.waitForTimeout(1200);
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/F1-street-pitch-drag.png` });
  // key turns the view
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(220);
  }
  await page.waitForTimeout(800);
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/G1-street-ArrowLeft.png` });
  // walk forward
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('w');
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(900);
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/D2-street-w.png` });
  note(`### 10 street after keys\n${JSON.stringify(await state(page), null, 1)}`);
});

test('11 draw a boundary that crosses the road', async ({ page }) => {
  await open(page);
  await view(page, 'Plan');
  const box = (await page.locator('.canvas-container').boundingBox())!;
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.47;
  await page.getByRole('button', { name: 'Draw a new boundary' }).click();
  await page.waitForTimeout(1000);
  for (const [dx, dy] of [[0, -95], [120, -125], [128, -20], [40, 0], [46, 95], [-70, 110]] as [number, number][]) {
    await page.mouse.move(cx + dx, cy + dy);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(400);
  }
  await page.screenshot({ path: `${SHOT}/51-draw-l-inprogress.png` });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2500);
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/52-draw-l-plan.png` });
  note(`### 11 drawn L\n${JSON.stringify(await state(page), null, 1)}\nshapes:\n${JSON.stringify(await planStudyShapes(page, 'draw-L'), null, 1)}`);
  await view(page, '3D');
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/53-draw-l-3d.png` });
  await view(page, 'Street');
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/54-draw-l-street.png` });
});

test('12 draw a concave boundary inside the old plot', async ({ page }) => {
  await open(page);
  await view(page, 'Plan');
  const box = (await page.locator('.canvas-container').boundingBox())!;
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.47;
  await page.getByRole('button', { name: 'Draw a new boundary' }).click();
  await page.waitForTimeout(900);
  for (const [dx, dy] of [[-30, -40], [35, -55], [35, 12], [2, 14], [2, 55], [-30, 55]] as [number, number][]) {
    await page.mouse.move(cx + dx, cy + dy);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(350);
  }
  await page.keyboard.press('Enter');
  await page.waitForTimeout(3000);
  await page.locator('.canvas-container').screenshot({ path: `${SHOT}/90-lconcat-plan.png` });
  note(`### 12 concave L\n${JSON.stringify(await state(page), null, 1)}`);
});

test('13 two extra shots: checklist head with ledger, and the tall-candidate taper rows', async ({ page }) => {
  await open(page);
  await openLedger(page);
  const pane = page.locator('.audit-pane');
  await pane.evaluate((el: any) => (el.scrollTop = 0));
  await page.waitForTimeout(500);
  await pane.screenshot({ path: `${SHOT}/32-assessment-checks.png` });
  note(`### 13 first checks\n${JSON.stringify((await state(page)).checks.slice(0, 10), null, 1)}`);
  // tall candidate
  await storey(page, 30);
  await page.locator('.scheme-choice').nth(1).click();
  await page.waitForTimeout(2600);
  await openLedger(page);
  await pane.evaluate((el: any) => (el.scrollTop = el.scrollHeight));
  await page.waitForTimeout(700);
  await pane.screenshot({ path: `${SHOT}/34-ledger-taper.png` });
  const led = await page.evaluate(() => {
    const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
    const rows = [...document.querySelectorAll('.floor-ledger tbody tr')].map((tr) => n((tr as HTMLElement).innerText));
    return { count: rows.length, rows: rows.slice(-6), foot: n((document.querySelector('.floor-ledger tfoot') as HTMLElement)?.innerText ?? '') };
  });
  note(`### 13 taper rows\n${JSON.stringify(led, null, 1)}`);
});

test('15 repeatability: five cold loads, same inputs', async ({ page }) => {
  const rows: any[] = [];
  for (let i = 0; i < 5; i++) {
    await page.goto(BASE + '/');
    await page.waitForSelector('canvas');
    await page.waitForTimeout(5000);
    rows.push(await page.evaluate(() => {
      const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
      const it = [...document.querySelectorAll('.finding')];
      const txt = (d: Element) => (d as HTMLElement).innerText;
      return {
        heading: n((document.querySelector('.checklist-heading') as HTMLElement)?.innerText ?? ''),
        items: it.length,
        pass: it.filter((d) => /MODEL PASS/.test(txt(d))).length,
        applied: it.filter((d) => /APPLIED/.test(txt(d))).length,
        unknown: it.filter((d) => /UNKNOWN/.test(txt(d))).length,
        fail: it.filter((d) => /\bFAIL\b/.test(txt(d))).length,
        gfa: n((document.querySelector('.gfa-total strong') as HTMLElement)?.innerText ?? ''),
        far: n((document.querySelector('.metrics-ledger') as HTMLElement)?.innerText ?? '').match(/Floor area ratio [0-9.]+×/)?.[0] ?? '',
      };
    }));
    await page.screenshot({ path: `${SHOT}/R${i}-reload.png` });
  }
  note(`### 15 five cold loads\n${JSON.stringify(rows, null, 1)}`);
  fs.writeFileSync(`${SHOT}/repeatability.json`, JSON.stringify(rows, null, 1));
});

test('18 checklist disclosure: count before and after expanding "Model and input checks"', async ({ page }) => {
  await open(page);
  const head = () => page.evaluate(() => {
    const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
    const it = [...document.querySelectorAll('.finding')];
    return {
      heading: n((document.querySelector('.checklist-heading') as HTMLElement)?.innerText ?? ''),
      visibleRows: it.filter((r) => ((r as HTMLElement).innerText || '').trim().length > 0).length,
      passRows: it.filter((r) => /MODEL PASS/.test((r as HTMLElement).innerText)).length,
      groupLabel: n(([...document.querySelectorAll('details.model-checks summary')][0] as HTMLElement)?.innerText ?? ''),
    };
  });
  note(`### 18a collapsed\n${JSON.stringify(await head(), null, 1)}`);
  await page.locator('.audit-pane').screenshot({ path: `${SHOT}/T0-checklist-collapsed.png` });
  await page.locator('details.model-checks summary').first().click();
  await page.waitForTimeout(700);
  note(`### 18b expanded\n${JSON.stringify(await head(), null, 1)}`);
  await page.locator('.audit-pane').screenshot({ path: `${SHOT}/T1-checklist-expanded.png` });
  await page.locator('.audit-pane').evaluate((el: any) => (el.scrollTop = 300));
  await page.waitForTimeout(400);
  await page.locator('.audit-pane').screenshot({ path: `${SHOT}/T2-checklist-expanded-mid.png` });
});

test('19 final audit-pane shots for the quoted rows', async ({ page }) => {
  const shootRow = async (file: string, label: string) => {
    await page.evaluate((t) => {
      const rows = [...document.querySelectorAll('.finding')];
      const hit = rows.find((r) => ((r as HTMLElement).innerText || '').includes(t));
      (hit as HTMLElement | undefined)?.scrollIntoView({ block: 'center' });
    }, label);
    await page.waitForTimeout(500);
    await page.locator('.audit-pane').screenshot({ path: `${SHOT}/${file}` });
  };
  await open(page);
  await page.locator('details.model-checks summary').first().click();
  await page.waitForTimeout(600);
  await shootRow('U0-checks-gfa-and-envelope.png', 'GFA floor ledger');
  await shootRow('U1-checks-coverage.png', 'Ground coverage');
  await shootRow('U2-checks-road-rules.png', 'Road-height plane');
  // scheme 02 for the high-rise rows
  await storey(page, 30);
  await page.locator('.scheme-choice').nth(1).click();
  await page.waitForTimeout(2600);
  if (await page.locator('details.model-checks').evaluate((d: any) => !d.open).catch(() => false)) {
    await page.locator('details.model-checks summary').first().click();
    await page.waitForTimeout(600);
  }
  await shootRow('U3-checks-highrise.png', 'High-rise public-road boundary setback');
  await shootRow('U4-checks-tall-envelope.png', 'Geometric envelope floor ledger');
});

test('20 rendered-floor-count rows for 30 requested and for Office 7', async ({ page }) => {
  const expand = async () => {
    const g = page.locator('details.model-checks').first();
    if (await g.count()) {
      const open = await g.evaluate((d: any) => d.open);
      if (!open) { await page.locator('details.model-checks summary').first().click(); await page.waitForTimeout(600); }
    }
  };
  const shoot = async (file: string, label: string) => {
    await page.evaluate((t) => {
      const hit = [...document.querySelectorAll('.finding')].find((r) => ((r as HTMLElement).innerText || '').includes(t));
      (hit as HTMLElement | undefined)?.scrollIntoView({ block: 'center' });
    }, label);
    await page.waitForTimeout(500);
    await page.locator('.audit-pane').screenshot({ path: `${SHOT}/${file}` });
  };
  const row = () => page.evaluate(() => {
    const hit = [...document.querySelectorAll('.finding')].find((r) => ((r as HTMLElement).innerText || '').includes('Rendered floor count'));
    return (hit as HTMLElement)?.innerText.replace(/\s+/g, ' ').trim() ?? '';
  });
  const head = () => page.evaluate(() => (document.querySelector('.checklist-heading') as HTMLElement)?.innerText.replace(/\s+/g, ' ').trim() ?? '');

  await open(page);
  await storey(page, 30);
  await expand();
  await shoot('U5-rendered-count-30req.png', 'Rendered floor count');
  const row30 = await row();

  await page.locator('.type-options').getByRole('button', { name: 'Office', exact: true }).click();
  await page.waitForTimeout(1600);
  await storey(page, 7);
  const collapsedAfter = await page.evaluate(() => {
    const g = document.querySelector('details.model-checks') as HTMLDetailsElement | null;
    return { exists: !!g, open: g?.open ?? null };
  });
  await expand();
  await shoot('U6-rendered-count-office7.png', 'Rendered floor count');
  const rowO = await row();
  note(`### 20 rows\nheading: ${await head()}\ncondo30: ${row30}\noffice7: ${rowO}\ngroup before expand after slider: ${JSON.stringify(collapsedAfter)}`);
});

test('21 office panel shows the floor-to-floor it changed', async ({ page }) => {
  await open(page);
  const before = await page.getByRole('slider', { name: 'Floor-to-floor' }).inputValue();
  await page.locator('.type-options').getByRole('button', { name: 'Office', exact: true }).click();
  await page.waitForTimeout(1600);
  const after = await page.getByRole('slider', { name: 'Floor-to-floor' }).inputValue();
  await page.screenshot({ path: `${SHOT}/20-office-panel.png` });
  note(`### 21 floor-to-floor: Condominium ${before} -> Office ${after}`);
});

test('22 condominium at 30 requested — full page, does anything explain 7', async ({ page }) => {
  await open(page);
  await storey(page, 30);
  await page.screenshot({ path: `${SHOT}/22-condo30-panel.png` });
  const prose = await page.evaluate(() => {
    const n = (s: string) => (s || '').replace(/\s+/g, ' ').trim();
    return {
      heading: n((document.querySelector('.assessment-heading') as HTMLElement)?.innerText ?? ''),
      gfaBlock: n((document.querySelector('.gfa-total')?.parentElement as HTMLElement)?.innerText ?? ''),
      metrics: n((document.querySelector('.metrics-ledger') as HTMLElement)?.innerText ?? ''),
    };
  });
  note(`### 22 condo 30\n${JSON.stringify(prose, null, 1)}`);
});



test('99 publish evidence into test-results/qa/architect', async () => {
  const dest = 'test-results/qa/architect';
  fs.mkdirSync(dest, { recursive: true });
  for (const f of fs.readdirSync(SHOT)) {
    if (/\.(png|md|txt|json|svg)$/.test(f)) fs.copyFileSync(`${SHOT}/${f}`, `${dest}/${f}`);
  }
});
