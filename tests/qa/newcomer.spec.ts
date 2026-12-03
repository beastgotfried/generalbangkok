/**
 * Newcomer persona QA spec.
 *
 * Persona: 71 years old, owned a Bangkok shophouse for forty years, not technical.
 * Does not know FAR, OSR, GFA, envelope, setback or massing. Weak eyesight, slow mouse,
 * no keyboard shortcuts. Anxious when the screen changes without an explanation.
 *
 * The spec drives the page the way that person would: mouse only, slow wheel, no keys.
 * page.evaluate() is used only to READ the DOM (text, computed style, scroll positions).
 *
 * Run (testDir in the root config is ./tests/e2e, so pass a config that includes tests/qa):
 *   npx playwright test tests/qa/newcomer.spec.ts --config=/tmp/sitelens-qa-newcomer.config.cjs
 *
 * Screenshots: test-results/qa/newcomer/ (mirrored to /tmp/qa/shots for reading).
 */
import { test } from '@playwright/test';
import { mkdir, copyFile } from 'node:fs/promises';

const SHOTS = '/Users/beastgotfried/project/oss/test-results/qa/newcomer';
const MIRROR = '/tmp/qa/shots';

async function shot(page: import('@playwright/test').Page, name: string) {
  await mkdir(SHOTS, { recursive: true });
  await mkdir(MIRROR, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
  await copyFile(`${SHOTS}/${name}.png`, `${MIRROR}/${name}.png`);
}

/** READ ONLY: every visible text node with its computed size, weight and colour. */
function inventory(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const rows: { text: string; px: number; weight: string; color: string; where: string }[] = [];
    const walk = (root: Element, where: string) => {
      for (const el of Array.from(root.children)) {
        const own = Array.from(el.childNodes)
          .filter(n => n.nodeType === 3)
          .map(n => (n.textContent ?? '').trim())
          .join(' ')
          .trim();
        if (own) {
          const cs = getComputedStyle(el);
          const box = el.getBoundingClientRect();
          if (box.width > 1 && box.height > 1) {
            rows.push({
              text: own.slice(0, 160),
              px: Math.round(parseFloat(cs.fontSize) * 10) / 10,
              weight: cs.fontWeight,
              color: cs.color,
              where: where.slice(0, 40),
            });
          }
        }
        walk(el, where);
      }
    };
    const shell = document.querySelector('.app-shell');
    for (const region of Array.from(shell?.querySelectorAll('header, aside, section') ?? [])) {
      walk(region, region.getAttribute('aria-label') ?? String(region.className));
    }
    return rows;
  });
}

/** READ ONLY: the words this persona says they do not know. */
const TERMS = ['FAR', 'GFA', 'OSR', 'envelope', 'setback', 'massing', 'floor area ratio', 'gross floor area', 'open-space ratio', 'floor plate', 'cadastral', 'model pass', 'frontage', 'reserve'];

test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 1366, height: 850 } });
test.setTimeout(180_000);

test('01 first impression, before touching anything', async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(700);
  await shot(page, '01-loading');
  await page.waitForTimeout(3300);
  await shot(page, '02-first-load');
  const rows = await inventory(page);
  const small = rows.filter(r => r.px < 13);
  console.log('TEXT_NODES', rows.length, 'UNDER_13PX', small.length);
  console.log('SMALLEST', JSON.stringify(rows.sort((a, b) => a.px - b.px).slice(0, 12)));
  console.log('BODY', (await page.evaluate(() => document.body.innerText)).slice(0, 1200));
  console.log('NO_HELP', JSON.stringify(await page.evaluate(() => Array.from(document.querySelectorAll('a,button'))
    .map(e => ((e.textContent ?? '') || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim())
    .filter(t => /help|about|guide|glossary|explain|learn|tutorial|start here/i.test(t)))));
});

test('02 how big is the land, how big could the building be', async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(5000);
  // The two numbers the persona wants, read where they sit before any click.
  const firstLook = await page.evaluate(() => ({
    plot: document.querySelector('.plot-metrics')?.innerText.replace(/\n/g, ' '),
    gfa: document.querySelector('.gfa-total')?.innerText.replace(/\n/g, ' '),
    metrics: document.querySelector('.metrics-ledger')?.innerText.replace(/\n/g, ' | '),
    headline: document.querySelector('.assessment-heading')?.innerText.replace(/\n/g, ' | '),
  }));
  console.log('FIRST_LOOK', JSON.stringify(firstLook));
  await shot(page, '03-numbers-without-a-click');

  // Hover the big building number and its label, as a person looking for an explanation.
  await page.getByText('Gross floor area', { exact: true }).hover();
  await page.waitForTimeout(1500);
  await shot(page, '04-hover-the-big-number');
  console.log('HOVER_HELP', JSON.stringify(await page.evaluate(() => ({
    tooltips: document.querySelectorAll('[role="tooltip"]').length,
    titles: document.querySelectorAll('[title],[data-tip],[data-tooltip]').length,
  }))));

  // Open the one list that might explain the numbers: the checklist row.
  const row = page.locator('.findings details').first();
  await row.scrollIntoViewIfNeeded();
  await row.locator('summary').click();
  await page.waitForTimeout(600);
  await row.scrollIntoViewIfNeeded();
  await shot(page, '05-open-one-checklist-row');
  console.log('ROW_TEXT', JSON.stringify(await page.evaluate(() => document.querySelector('.findings details')?.innerText.replace(/\n/g, ' | '))));

  // Count what a newcomer must click to reach a sentence in plain words about the result.
  const heading = page.locator('.checklist-heading');
  await heading.scrollIntoViewIfNeeded();
  await shot(page, '06-checklist-heading');
  console.log('CHIPS', JSON.stringify(await page.evaluate(() => Array.from(document.querySelectorAll('.finding-label')).map(e => e.innerText))));
});

test('03 do the words get explained anywhere', async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(5000);
  const hits = await page.evaluate((terms) => {
    const text = document.body.innerText;
    return terms.map(t => [t, (text.match(new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')) ?? []).length]);
  }, TERMS);
  console.log('TERM_HITS', JSON.stringify(hits));
  console.log('DEFINITIONS', JSON.stringify(await page.evaluate(() => ({
    means: /means|stands for|refers to|is short for|glossary|definition/i.test(document.body.innerText),
    tooltips: document.querySelectorAll('[role="tooltip"],[title]').length,
  }))));

  // The one details panel that looks like it explains something.
  const assumptions = page.locator('summary', { hasText: 'Assumptions and limitations' });
  await assumptions.scrollIntoViewIfNeeded();
  await assumptions.click();
  await page.waitForTimeout(700);
  await assumptions.scrollIntoViewIfNeeded();
  await shot(page, '07-assumptions-open');
  const warnings = await page.evaluate(() => document.querySelector('.assessment-warnings')?.innerText ?? '');
  console.log('ASSUMPTIONS', JSON.stringify(warnings.slice(0, 1200)));

  // Then the Sources tab, the other place with words about the data.
  await page.getByRole('button', { name: 'Sources', exact: true }).click();
  await page.waitForTimeout(900);
  await shot(page, '08-sources-tab');
  console.log('SOURCES', JSON.stringify((await page.evaluate(() => document.querySelector('.audit-pane')?.innerText ?? '')).slice(0, 900)));
});

test('04 text that is too small or too faint', async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(5000);
  await shot(page, '09-small-text');
  const rows = await inventory(page);
  const quoted = [
    'Gray: existing, estimated heights',
    'Outlined on the ground',
    'Reference profile',
    'Mapped land use',
    'Candidates may use less',
    'Assumed reserve, independent',
    'Screening assumption; detailed',
    'Early feasibility under stated assumptions',
    'Silom study area · synthetic boundaries',
    'Needs verification',
  ];
  const found = quoted.map(q => {
    const row = rows.find(r => r.text.startsWith(q));
    return { quote: q, px: row?.px ?? null, color: row?.color ?? null, where: row?.where ?? null, full: row?.text ?? null };
  });
  console.log('QUOTED_SIZES', JSON.stringify(found, null, 1));
  console.log('SIZE_BUCKETS', JSON.stringify(rows.reduce<Record<string, number>>((acc, r) => {
    const k = `${r.px}px`;
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {})));
});

test('05 the three view buttons, mouse only', async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(5000);
  await shot(page, '10-3d');
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page.waitForTimeout(1800);
  await shot(page, '11-plan');
  await page.getByRole('button', { name: 'Street', exact: true }).click();
  await page.waitForTimeout(2200);
  await shot(page, '12-street');
  const streetCaption = await page.evaluate(() => document.querySelector('.map-caption')?.innerText.split('\n')[0] ?? '');
  // Try the mouse in Street view: drag, then wheel. A person without the keyboard.
  await page.mouse.move(700, 450);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(700 + i * 20, 450);
    await page.waitForTimeout(60);
  }
  await page.mouse.up();
  await page.waitForTimeout(1000);
  await shot(page, '13-street-after-drag');
  await page.mouse.move(700, 450);
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(1000);
  await shot(page, '14-street-after-wheel');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await page.waitForTimeout(1600);
  await shot(page, '15-back-to-3d');
  console.log('STREET_CAPTION', JSON.stringify(streetCaption));
  console.log('STREET_LABELS', JSON.stringify(await page.evaluate(() => ({
    legend: document.querySelector('.layer-controls')?.innerText.replace(/\n/g, ' | '),
    pill: document.querySelector('.map-status')?.innerText.trim(),
    walker: document.querySelector('.street-hud')?.innerText.replace(/\n/g, ' | ') ?? null,
  }))));
});

test('06 a mistake, and the way back', async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(5000);
  const read = () => page.evaluate(() => ({
    geometry: document.querySelector('select[aria-label="Example geometry"]')?.selectedOptions?.[0]?.textContent,
    area: document.querySelector('.plot-metrics')?.innerText.replace(/\n/g, ' '),
    gfa: document.querySelector('.gfa-total')?.innerText.replace(/\n/g, ' '),
    storeys: document.querySelectorAll('.slider-field output')[0]?.innerText,
    status: document.querySelector('.map-status')?.innerText.trim(),
    alerts: Array.from(document.querySelectorAll('[role="alert"]')).map(e => e.innerText.replace(/\n/g, ' ')),
    live: Array.from(document.querySelectorAll('[aria-live]')).map(e => e.innerText.trim()),
  }));
  console.log('START', JSON.stringify(await read()));

  // Mistake 1: the site dropdown, which reads like a harmless example selector.
  await page.getByLabel('Example geometry').selectOption({ label: 'Compact site' });
  await page.waitForTimeout(2400);
  await shot(page, '16-geometry-changed');
  console.log('AFTER_GEOMETRY', JSON.stringify(await read()));

  // Look for a way back, in the obvious place first: the round arrow on the map.
  await page.getByRole('button', { name: 'Reset view' }).click();
  await page.waitForTimeout(900);
  await shot(page, '17-after-reset-view');
  console.log('AFTER_RESET_VIEW', JSON.stringify(await read()));

  // Then the foot of the left column.
  await page.mouse.move(200, 600);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(220);
  }
  await page.waitForTimeout(400);
  await shot(page, '18-left-column-foot');
  await page.getByRole('button', { name: 'Reset this study' }).click();
  await page.waitForTimeout(1600);
  await shot(page, '19-after-reset-study');
  console.log('AFTER_RESET_STUDY', JSON.stringify(await read()));

  // Mistake 2: a slow drag of Target storeys to the far right.
  const rail = page.getByRole('slider', { name: 'Target storeys' });
  await rail.scrollIntoViewIfNeeded();
  const box = (await rail.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + box.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) {
    await page.mouse.move(box.x + 10 + (box.width - 10) * i / 20, box.y + box.height / 2);
    await page.waitForTimeout(70);
  }
  await page.mouse.up();
  await page.waitForTimeout(2600);
  await shot(page, '20-storeys-dragged');
  console.log('AFTER_STOREYS_DRAG', JSON.stringify(await read()));
  console.log('CARDS_AFTER_DRAG', JSON.stringify(await page.evaluate(() => Array.from(document.querySelectorAll('[aria-label="Concept designs"] > *')).map(c => (c.textContent ?? '').replace(/\s+/g, ' ').trim()))));
  console.log('UNDO_CONTROLS', JSON.stringify(await page.evaluate(() => Array.from(document.querySelectorAll('button,a'))
    .map(e => ((e.textContent ?? '') || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim())
    .filter(t => /undo|revert|restore|cancel|back/i.test(t)))));

  // Mistake 3: the boundary drawing mode, entered by a hesitant click, then left by the X.
  await page.getByRole('button', { name: 'Draw a new boundary' }).click();
  await page.waitForTimeout(900);
  await shot(page, '21-drawing-mode');
  await page.mouse.click(700, 500);
  await page.waitForTimeout(1200);
  await shot(page, '22-drawing-one-point');
  const finish = page.getByRole('button', { name: 'Finish', exact: true });
  console.log('FINISH_DISABLED', await finish.isDisabled());
  await shot(page, '23-finish-unavailable');
  await page.getByRole('button', { name: 'Cancel drawing' }).click();
  await page.waitForTimeout(1400);
  await shot(page, '24-after-cancel-drawing');
  console.log('AFTER_CANCEL', JSON.stringify(await read()));
});

test('07 what looks broken or unfinished', async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(5000);
  // The card labels a person reads first.
  console.log('CARDS', JSON.stringify(await page.evaluate(() => Array.from(document.querySelectorAll('[aria-label="Concept designs"] > *'))
    .map(c => (c.textContent ?? '').replace(/\s+/g, ' ').trim()))));
  // The bottom of the right column, where the list is cut by the pane edge.
  await page.mouse.move(1200, 700);
  await page.mouse.wheel(0, 260);
  await page.waitForTimeout(600);
  await shot(page, '25-checklist-cut-by-pane-edge');
  console.log('PANE', JSON.stringify(await page.evaluate(() => {
    const p = document.querySelector('.audit-pane') as HTMLElement;
    return { scrollTop: p.scrollTop, max: p.scrollHeight - p.clientHeight, visibleBar: getComputedStyle(p).scrollbarWidth, lastItem: p.querySelector('.findings details:last-of-type strong')?.textContent };
  })));
  // The smallest labels in the interface.
  await page.getByRole('button', { name: 'Sources', exact: true }).click();
  await page.waitForTimeout(800);
  await shot(page, '26-sources');
  await page.getByRole('button', { name: 'Assessment', exact: true }).click();
  await page.waitForTimeout(700);
  // A one-storey design, to read the card labels again.
  const rail = page.getByRole('slider', { name: 'Target storeys' });
  await rail.scrollIntoViewIfNeeded();
  const box = (await rail.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 14; i++) {
    await page.mouse.move(box.x + box.width / 2 - (box.width / 2 - 2) * i / 14, box.y + box.height / 2);
    await page.waitForTimeout(60);
  }
  await page.mouse.up();
  await page.waitForTimeout(2400);
  await shot(page, '27-one-storey');
  console.log('ONE_STOREY_CARDS', JSON.stringify(await page.evaluate(() => Array.from(document.querySelectorAll('[aria-label="Concept designs"] > *'))
    .map(c => (c.textContent ?? '').replace(/\s+/g, ' ').trim()))));
  console.log('RAW_IDS', JSON.stringify(await page.evaluate(() => {
    const t = document.querySelector('.audit-pane')?.innerText ?? '';
    return Array.from(new Set((t.match(/\b[a-z]+:[a-z-]+\b/g) ?? [])));
  })));
});

test('08 choosing the other design, with no word for choice', async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(5000);
  await shot(page, '28-two-designs-before-choice');
  await page.getByText('Slender footprint', { exact: true }).click();
  await page.waitForTimeout(2200);
  await shot(page, '29-second-design-chosen');
  console.log('CHOSEN', JSON.stringify(await page.evaluate(() => ({
    heading: document.querySelector('.assessment-heading h2')?.innerText,
    gfa: document.querySelector('.gfa-total')?.innerText.replace(/\n/g, ' '),
    selectedWords: /selected|chosen|current/i.test(document.querySelector('[aria-label="Concept designs"]')?.innerText ?? ''),
    cards: Array.from(document.querySelectorAll('[aria-label="Concept designs"] > *')).map(c => (c.textContent ?? '').replace(/\s+/g, ' ').trim()),
  }))));
});

test('09 the bottom of the only explanation panel', async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(5000);
  const assumptions = page.locator('summary', { hasText: 'Assumptions and limitations' });
  await assumptions.scrollIntoViewIfNeeded();
  await assumptions.click();
  await page.waitForTimeout(600);
  // Scroll the right column to its end, as a slow reader would.
  await page.mouse.move(1200, 700);
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(220);
  }
  await page.waitForTimeout(700);
  await shot(page, '30-assumptions-bottom');
  console.log('PANE_END', JSON.stringify(await page.evaluate(() => {
    const p = document.querySelector('.audit-pane') as HTMLElement;
    return { top: p.scrollTop, max: p.scrollHeight - p.clientHeight, tail: p.innerText.slice(-900) };
  })));
});

test('10 the two tick boxes over the model', async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(5000);
  await shot(page, '31-ticks-both-on');
  const envelope = page.getByLabel('Height envelope');
  await envelope.click();
  await page.waitForTimeout(1400);
  await shot(page, '32-envelope-off');
  await envelope.click();
  await page.waitForTimeout(1200);
  const context = page.getByLabel('Existing context');
  await context.click();
  await page.waitForTimeout(1400);
  await shot(page, '33-context-off');
  await context.click();
  await page.waitForTimeout(1200);
  await shot(page, '34-both-on-again');
  console.log('TICKS', JSON.stringify(await page.evaluate(() => ({
    envelope: (document.querySelector('input[type="checkbox"]') as HTMLInputElement)?.checked,
    status: document.querySelector('.map-status')?.innerText.trim(),
    note: document.querySelector('.layer-controls small')?.innerText,
  }))));
});
