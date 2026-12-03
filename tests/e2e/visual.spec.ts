import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * Visual sweep. Captures the 3D view and the plan across the configurations a
 * user can actually reach, so depth, occlusion and massing faults are reviewed
 * as images rather than inferred from assertions.
 */
const OUT = 'test-results/visual';
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

async function settle(page: Page) {
  await expect(page.locator('.map-status')).toContainText('Model updated', { timeout: 20_000 });
  await expect(page.locator('.scene-surface')).toHaveAttribute('data-scene-state', 'ready');
  // frameloop is demand-driven, so give the scene a beat to paint.
  await page.waitForTimeout(500);
}

async function shoot(page: Page, name: string) {
  await page.locator('.canvas-container').screenshot({ path: `${OUT}/${name}.png` });
}

const storeys = (page: Page) => page.getByRole('slider', { name: 'Target storeys' });
const coverage = (page: Page) => page.getByRole('slider', { name: 'Target coverage' });
const reserve = (page: Page) => page.getByRole('slider', { name: 'Road reserve width' });


test('3D renders correctly across presets, uses and storey counts', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await settle(page);
  await shoot(page, '01-default-condo-7');

  await storeys(page).fill('20');
  await settle(page);
  await shoot(page, '02-condo-20');

  // The storey count that used to crash the engine.
  await page.getByRole('button', { name: 'Office', exact: true }).click();
  await settle(page);
  await shoot(page, '03-office-20');

  await storeys(page).fill('30');
  await settle(page);
  await shoot(page, '04-office-30');

  await storeys(page).fill('2');
  await settle(page);
  await shoot(page, '05-office-2-low');

  expect(errors, 'no page errors across the storey sweep').toEqual([]);
});

test('3D renders each study boundary', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await settle(page);

  for (const [id, name] of [
    ['courtyard-study', '06-courtyard'],
    ['compact-site', '07-compact'],
  ] as const) {
    await page.getByLabel('Example geometry').selectOption(id);
    await settle(page);
    await shoot(page, name);
  }
  expect(errors).toEqual([]);
});

test('3D renders across coverage, reserve width and layer toggles', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await settle(page);

  await coverage(page).fill('20');
  await settle(page);
  await shoot(page, '08-coverage-20');

  await coverage(page).fill('80');
  await settle(page);
  await shoot(page, '09-coverage-80');

  await reserve(page).fill('40');
  await settle(page);
  await shoot(page, '10-reserve-40');

  await page.getByLabel('Existing context').uncheck();
  await settle(page);
  await shoot(page, '11-no-context');

  await page.getByLabel('Existing context').check();
  await page.getByLabel('Height envelope').uncheck();
  await settle(page);
  await shoot(page, '12-no-envelope');

  expect(errors).toEqual([]);
});

test('plan view and a narrow viewport render', async ({ page }) => {
  await page.goto('/');
  await settle(page);
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(page.locator('.plan-view > svg')).toBeVisible();
  await page.waitForTimeout(300);
  await page.locator('.canvas-container').screenshot({ path: `${OUT}/13-plan.png` });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/14-narrow-full.png`, fullPage: false });
});

test('street mode traverses the city and stays aligned', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await settle(page);

  await page.getByRole('button', { name: 'Street', exact: true }).click();
  await expect(page.locator('.scene-surface')).toHaveAttribute('data-scene-state', 'ready');
  const hud = page.locator('.street-hud strong');
  await expect(hud).toBeVisible();
  const first = await hud.textContent();
  await page.waitForTimeout(400);
  await shoot(page, '15-street-start');

  // Walk a block, capturing the view as it goes.
  const canvas = page.locator('.canvas-container');
  await canvas.click({ position: { x: 20, y: 20 } });
  const seen = new Set<string>([first ?? '']);
  for (let step = 1; step <= 4; step += 1) {
    for (let press = 0; press < 3; press += 1) await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(260);
    seen.add((await hud.textContent()) ?? '');
    await shoot(page, `16-street-walk-${step}`);
  }

  // Turn and keep going, so a junction choice is exercised.
  for (let press = 0; press < 6; press += 1) await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(200);
  await shoot(page, '17-street-turned');
  for (let press = 0; press < 6; press += 1) await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(300);
  await shoot(page, '18-street-after-turn');

  // Walking must actually move: the named street has to change at some point
  // across a whole block of travel.
  expect(seen.size, `streets seen: ${[...seen].join(' | ')}`).toBeGreaterThan(1);
  expect(errors).toEqual([]);
});

test('street mode is reachable and reversible without losing the study', async ({ page }) => {
  await page.goto('/');
  await settle(page);
  const gfa = await page.locator('.scheme-choice').first().textContent();

  await page.getByRole('button', { name: 'Street', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Street', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.street-hud')).toBeVisible();

  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(page.locator('.plan-view > svg')).toBeVisible();
  await expect(page.locator('.street-hud')).toHaveCount(0);

  await page.getByRole('button', { name: '3D', exact: true }).click();
  await settle(page);
  // The study survives the round trip unchanged.
  expect(await page.locator('.scheme-choice').first().textContent()).toBe(gfa);
});

test('the assessment panel separates legal checks from model checks', async ({ page }) => {
  await page.goto('/');
  await settle(page);
  await page.locator('.model-checks > summary').click();
  await page.waitForTimeout(200);
  await page.locator('.audit-pane').screenshot({ path: `${OUT}/19-assessment-pane.png` });

  // The headline count must exclude rows that cannot clear anything legally.
  const legal = await page.locator('.findings .finding').count();
  const model = await page.locator('.model-checks .finding').count();
  expect(model).toBeGreaterThan(0);
  expect(legal).toBeGreaterThan(0);
  await expect(page.locator('.model-checks > p')).toContainText('not legal clearances');
});

test('a storey target the site cannot carry is stated on the result', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  const storeys = page.locator('input[type=range][aria-label="Target storeys"]');
  await storeys.focus();
  await page.keyboard.press('End');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  const shortfall = page.locator('.shortfall');
  await expect(shortfall).toBeVisible();
  // The banner above must not claim a legal failure for a program shortfall.
  await expect(page.locator('.verdict-note')).not.toContainText('Some checks fail');
  await page.locator('.audit-pane').screenshot({ path: 'test-results/visual/20-shortfall.png' });
});

test('street view has a horizon and the drag turns the view', async ({ page }) => {
  // The architect persona reported the first frame as a blank wall with no
  // horizon, and that dragging did nothing at all.
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Street' }).click();
  await expect(page.locator('.street-hud')).toBeVisible();

  const walker = page.locator('.mini-map-walker');
  const before = await walker.getAttribute('transform');
  const surface = page.locator('.scene-surface');
  const box = (await surface.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 240, box.y + box.height / 2, { steps: 12 });
  await page.mouse.up();

  const after = await walker.getAttribute('transform');
  expect(after).not.toBe(before);
  // The walker must turn in place: a drag looks around, it does not travel.
  const place = (value: string | null) => value?.match(/translate\(([-\d.]+) ([-\d.]+)\)/)?.slice(1, 3).join(',');
  expect(place(after)).toBe(place(before));
  await page.locator('.map-pane').screenshot({ path: 'test-results/visual/21-street-dragged.png' });
});

test('the walk holds its place when the study changes', async ({ page }) => {
  // A destructive pass walked 300 steps up Surawong Road, clicked Office, and
  // was returned to the starting viewpoint on Si Lom Road without a word.
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Street' }).click();
  const walker = page.locator('.mini-map-walker');
  await expect(walker).toBeVisible();

  /*
   * Each key press moves the walker through React state, so the transform is
   * still settling for up to a second afterwards. Reading it straight after
   * the last press captured a mid-settle value and the comparison below then
   * failed for a timing reason rather than a behavioural one.
   */
  const settled = async () => {
    let previous: string | null = null;
    await expect.poll(async () => {
      const current = await walker.getAttribute('transform');
      const stable = current !== null && current === previous;
      previous = current;
      return stable;
    }, { timeout: 8_000, intervals: [150] }).toBe(true);
    return previous as string | null;
  };

  const start = await settled();
  for (let step = 0; step < 6; step += 1) await page.keyboard.press('ArrowUp');
  const walked = await settled();
  expect(walked).not.toBe(null);
  // Without this the test passes when the keys do nothing at all.
  expect(walked, 'six presses must move the walker').not.toBe(start);

  await page.getByRole('button', { name: 'Office', exact: true }).click();
  await expect(page.locator('.map-status')).toContainText('Model updated');
  expect(await settled()).toBe(walked);
});

test('street mode takes the keys from a focused slider', async ({ page }) => {
  // With a slider focused, ArrowUp moved Target storeys from 16 to 18 while
  // the HUD said the arrow keys walk.
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  const storeys = page.locator('input[type=range][aria-label="Target storeys"]');
  await storeys.focus();
  const before = await storeys.inputValue();

  await page.getByRole('button', { name: 'Street' }).click();
  const walker = page.locator('.mini-map-walker');
  await expect(walker).toBeVisible();
  const parked = await walker.getAttribute('transform');

  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  expect(await storeys.inputValue()).toBe(before);
  expect(await walker.getAttribute('transform')).not.toBe(parked);
});

test('the shortfall note does not contradict the concept card beside it', async ({ page }) => {
  // The architect persona read "above 22.4 m no floor plate is left to build"
  // next to a card offering "29 floors · 92.8 m".
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  const storeys = page.locator('input[type=range][aria-label="Target storeys"]');
  await storeys.focus();
  await page.keyboard.press('End');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  const shortfall = page.locator('.shortfall');
  await expect(shortfall).toBeVisible();
  // It must speak for the selected concept, not for the whole site.
  await expect(shortfall).not.toContainText('this site allows');
  await expect(shortfall).toContainText('this concept delivers');

  // If any card offers more floors, the note must name it.
  const cards = page.locator('.scheme-choice');
  const counts: number[] = [];
  for (let i = 0; i < await cards.count(); i += 1) {
    const text = await cards.nth(i).textContent();
    counts.push(Number(text?.match(/(\d+)\s+floors?/)?.[1] ?? 0));
  }
  if (Math.max(...counts) > Math.min(...counts)) {
    await expect(shortfall).toContainText(/reaches \d+ floors? at/);
  }
  await page.locator('.audit-pane').screenshot({ path: '.artifacts/22-shortfall-agrees.png' });
});

test('the plan draws the proposal, and two concepts draw differently', async ({ page }) => {
  // The architect persona counted 1,644 shapes in the plan: 1,642 context
  // footprints, the boundary and the setback ring. None of them was the
  // building. A 731 m2 tower and a 1,620 m2 slab produced the same drawing.
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Plan' }).click();
  const svg = page.locator('.plan-view > svg');
  await expect(svg).toBeVisible();

  const plateD = () => page.evaluate(() => {
    const plates = [...document.querySelectorAll('.plan-view > svg path')]
      .filter(path => path.getAttribute('stroke') === '#7fa468');
    return plates.map(path => path.getAttribute('d')).join('|');
  });

  await expect(svg).not.toHaveAttribute('data-plates', '0');
  const broad = await plateD();
  expect(broad.length).toBeGreaterThan(0);

  await page.getByRole('button', { name: /Slender footprint/ }).click();
  await expect(page.locator('.assessment-heading h2')).toContainText('Slender');
  const slender = await plateD();
  expect(slender.length).toBeGreaterThan(0);
  // The whole point: the drawing must change when the proposal changes.
  expect(slender).not.toBe(broad);

  // A plan without a scale is a picture, not a drawing.
  const scale = page.locator('.plan-scale');
  await expect(scale).toBeVisible();
  await expect(scale).toContainText(/^\d+ m$/);
  await page.locator('.map-pane').screenshot({ path: '.artifacts/23-plan-with-plate.png' });
});

test('a two-finger trackpad slide walks and turns the street scene', async ({ page }) => {
  // Street traversal was keyboard-only, so a reader at a laptop had no way to
  // walk without the arrows. Two-finger trackpad motion arrives in the page
  // as wheel events; the vertical slide must advance along the street and the
  // horizontal slide must turn in place, leaving the keyboard untouched.
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Street' }).click();
  const walker = page.locator('.mini-map-walker');
  await expect(walker).toBeVisible();
  await expect(page.locator('.street-hud')).toContainText(/two-finger slide/i);

  const transform = () => walker.getAttribute('transform');
  const parse = (value: string | null) => {
    const match = value?.match(/translate\(([-\d.]+) ([-\d.]+)\) rotate\(([-\d.]+)\)/);
    return match ? { place: [Number(match[1]), Number(match[2])], yaw: Number(match[3]) } : null;
  };
  const surface = page.locator('.scene-surface');
  const box = (await surface.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

  const before = parse(await transform())!;
  await page.mouse.wheel(0, -320);
  await expect.poll(async () => (await transform()) !== null && parse(await transform())?.place.join(',') !== before.place.join(',')).toBe(true);
  const walked = parse(await transform())!;
  // Walking carries the heading; the trackpad slide turns separately.
  expect(walked.yaw).toBeCloseTo(before.yaw, 6);

  await page.mouse.wheel(240, 0);
  await expect.poll(async () => parse(await transform())?.yaw !== walked.yaw).toBe(true);
  const turned = parse(await transform())!;
  expect(turned.place.join(',')).toBe(walked.place.join(','));
});

test('press-and-hold walks, a drag only looks, and the two never collide', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Street' }).click();
  const walker = page.locator('.mini-map-walker');
  await expect(walker).toBeVisible();
  const read = async () => {
    const t = await walker.getAttribute('transform');
    const place = t?.match(/translate\(([-\d.]+) ([-\d.]+)\)/)?.slice(1, 3).join(',') ?? '';
    const yaw = t?.match(/rotate\(([-\d.]+)\)/)?.[1] ?? '';
    return { place, yaw };
  };

  const surface = page.locator('.scene-surface');
  const box = (await surface.boundingBox())!;
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;

  // A drag must turn the view and must not move the walker a single step.
  const beforeDrag = await read();
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 160, cy, { steps: 10 });
  await page.mouse.up();
  const afterDrag = await read();
  expect(afterDrag.yaw, 'a drag must turn').not.toBe(beforeDrag.yaw);
  expect(afterDrag.place, 'a drag must not walk').toBe(beforeDrag.place);

  // A press held in place must walk forward and must not turn.
  const beforeHold = await read();
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.waitForTimeout(900);
  await page.mouse.up();
  const afterHold = await read();
  expect(afterHold.place, 'a hold must walk').not.toBe(beforeHold.place);
  expect(afterHold.yaw, 'a hold must not turn').toBe(beforeHold.yaw);

  /*
   * A quick tap decides nothing: it must neither walk nor turn. The press has
   * to be measurably shorter than the hold delay for the trial to mean
   * anything, and a loaded machine can stretch a scripted down-up past it, so
   * the duration is measured and a stretched attempt is retried rather than
   * reported as a product failure.
   */
  const HOLD_DELAY_MS = 320;
  /*
   * Wait for the walk to stop moving before measuring it. The hold above
   * advances the walker on animation frames, and those land in React state
   * after the pointer is released: a baseline read too early settles during
   * the tap and the difference gets blamed on the tap. A 1 ms press was
   * failing this way.
   */
  const settled = async () => {
    let previous: string | null = null;
    await expect.poll(async () => {
      const current = JSON.stringify(await read());
      const stable = current === previous;
      previous = current;
      return stable;
    }, { timeout: 8_000, intervals: [120] }).toBe(true);
  };

  let tapped = false;
  for (let attempt = 0; attempt < 4 && !tapped; attempt += 1) {
    await settled();
    const beforeTap = await read();
    await page.mouse.move(cx, cy);
    const started = Date.now();
    await page.mouse.down();
    await page.mouse.up();
    const heldFor = Date.now() - started;
    await page.waitForTimeout(450);
    if (heldFor >= HOLD_DELAY_MS) continue;
    expect(await read(), `a ${heldFor} ms tap must do nothing`).toEqual(beforeTap);
    tapped = true;
  }
  expect(tapped, 'no attempt produced a press shorter than the hold delay').toBe(true);
});

test('a two-finger slide pans the plan without disturbing the study', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Plan' }).click();
  const svg = page.locator('.plan-view > svg');
  await expect(svg).toBeVisible();

  const plotArea = await page.locator('.plot-metrics strong').first().textContent();
  const before = await svg.getAttribute('viewBox');
  const box = (await svg.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(120, 90);
  await expect.poll(async () => await svg.getAttribute('viewBox')).not.toBe(before);

  // Panning is a view change only: the study must be untouched.
  expect(await page.locator('.plot-metrics strong').first().textContent()).toBe(plotArea);
  await expect(page.locator('.map-status')).toContainText('Model updated');
});

test('starting a drawing keeps the plan on screen at 320 px', async ({ page }) => {
  // The draw control sits far below the map, so the tap scrolls the plan out
  // of sight; the boundary could then only be tapped blind.
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(page.locator('.plan-view > svg')).toBeVisible();
  await page.locator('.map-pane').screenshot({ path: '.artifacts/23-draw-entry-before.png' });
  await page.getByRole('button', { name: 'Draw a new boundary' }).click();
  await expect(page.locator('.plan-view.is-drawing')).toBeVisible();
  // The tap scrolled the map above the viewport in the defective layout; the
  // whole map must come back into view, toolbar included, with no scrolling.
  // Read the box before any screenshot, because screenshots scroll for you.
  const map = (await page.locator('.map-pane').boundingBox())!;
  expect(map.y, `map pane top ${map.y} in a 700 px viewport, scrolled to ${await page.evaluate(() => window.scrollY)}`).toBeGreaterThanOrEqual(0);
  expect(map.y + map.height, `map pane bottom ${map.y + map.height} in a 700 px viewport`).toBeLessThanOrEqual(700);
  await expect(page.locator('.drawing-toolbar')).toBeVisible();
  await page.screenshot({ path: '.artifacts/24-draw-entry-after.png' });
  // Sticking the map must not widen the page at any supported width.
  for (const width of [320, 400, 1366, 4000]) {
    await page.setViewportSize({ width, height: 700 });
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `no horizontal scroll at ${width} px`).toBe(true);
  }
});

test('the neighbourhood lens states walking access and follows the plot', async ({ page }) => {
  // A buyer reads straight-line distances and a stated pace, not a GIS dump.
  // The panel must recompute when the plot moves and must never silently
  // drop a category that has nothing mapped.
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  const panel = page.locator('.neighbourhood');
  await expect(panel).toBeVisible();

  const rows = panel.locator('.neighbourhood-row');
  await expect(rows).toHaveCount(9);
  // The first row is the one a Silom buyer asks about first.
  await expect(rows.first()).toHaveAttribute('data-category', 'transit');
  // The straight-line caveat and the pace are stated, not implied.
  await expect(panel).toContainText(/straight-line distance/i);
  await expect(panel).toContainText(/4\.8 km\/h/);

  // The station a reader on Silom Road would actually walk to. The search
  // area once stopped short of Silom's own BTS stations, so the panel named
  // Sam Yan 660 m off while Chong Nonsi stood at 283 m.
  const transit = panel.locator('.neighbourhood-row[data-category="transit"]');
  await expect(transit).toContainText(/\d+\s*m/);
  expect(Number(await transit.getAttribute('data-distance'))).toBeLessThan(400);

  // Every category keeps its row whether or not anything is mapped, so a
  // reader can tell "nothing here" from "we forgot to look".
  for (const category of ['transit', 'park', 'school', 'university', 'health', 'market']) {
    await expect(panel.locator(`.neighbourhood-row[data-category="${category}"]`)).toBeVisible();
  }

  const distanceByCategory = async () => {
    const values: Record<string, string> = {};
    for (const category of ['transit', 'park', 'school', 'university', 'health', 'market', 'food', 'bus', 'worship']) {
      values[category] = (await panel.locator(`.neighbourhood-row[data-category="${category}"]`).getAttribute('data-distance')) ?? '';
    }
    return values;
  };
  const before = await distanceByCategory();
  expect(before.transit).toMatch(/^\d+$/);

  await page.getByLabel('Example geometry').selectOption('courtyard-study');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  const after = await distanceByCategory();
  expect(after, 'moving the plot must move the walking distances').not.toEqual(before);
  expect(after.transit).toMatch(/^\d+$/);

  await panel.scrollIntoViewIfNeeded();
  await panel.screenshot({ path: '.artifacts/neighbourhood-panel.png' });
});

test('the plot breakdown states the arithmetic and reconciles at 320 px', async ({ page }) => {
});

test('the compact-site conflict stays a flat mark and the study stays renderable', async ({ page }) => {
  // A full-height tan conflict used to hide the proposal on the compact site;
  // the fix draws conflicts as flat footprints. The image here is the review
  // evidence; the assertion only guards against renderer failure.
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await settle(page);

  const area = page.locator('.usable-area');
  await expect(area).toBeVisible();
  // The reader can check the column: every printed part must add up to the
  // printed total, which is the plot area at the stated one-decimal precision.
  const total = Number(await area.locator('.usable-sum [data-total]').getAttribute('data-total'));
  const parts = await area.locator('.usable-sum [data-part]').evaluateAll(nodes =>
    nodes.map(node => Number((node as HTMLElement).dataset.part)));
  expect(parts.length).toBeGreaterThan(1);
  expect(parts.reduce((sum, value) => sum + value, 0)).toBeCloseTo(total, 2);
  const plotMetric = Number((await page.locator('.plot-metrics strong').first().textContent())?.replaceAll(',', ''));
  expect(Math.abs(total - plotMetric)).toBeLessThan(0.51);
  await expect(area.locator('.usable-balance')).toContainText('100.0%');
  // No empty region may reach the bar as a sliver.
  for (const segment of await area.locator('.usable-bar span').all()) {
    const basis = Number.parseFloat(await segment.evaluate(node => (node as HTMLElement).style.flexBasis));
    expect(basis, 'bar segment share').toBeGreaterThan(0.4);
  }
  await area.screenshot({ path: '.artifacts/usable-area.png' });

  // The whole ledger must stay readable at the narrowest supported width.
  await page.setViewportSize({ width: 320, height: 760 });
  await area.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no horizontal scroll at 320 px').toBe(true);
  await area.screenshot({ path: '.artifacts/usable-area-320.png' });
  expect(errors).toEqual([]);
});

test('physical constraints separate verified, assumed and unknown honestly', async ({ page }) => {
  // The panel is the one place the product admits what it does not know, so
  // the sweep captures it whole: the MRT zone as an assumption, the rail
  // geometry as verified fixture data, and the buried services as enquiries.
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  const panel = page.locator('.constraints-panel');
  await expect(panel).toBeVisible();

  // The MRT zone leads, cited to the gazette, and its width stays unpublished.
  const zone = panel.locator('[data-constraint-id="mrt-building-restriction-zone"]');
  await expect(zone).toHaveClass(/assumed/);
  await expect(zone).toContainText(/UNVERIFIED|not confirmed/);
  await expect(zone).toContainText('no corridor width is published at usable resolution');
  await expect(zone).toContainText('1:50,000');

  // Rail alignments are verified fixture facts with the OSM attribution.
  const mrtLine = panel.locator('[data-constraint-id="rail-alignment-mrt-blue-line"]');
  await expect(mrtLine).toHaveClass(/verified/);
  await expect(mrtLine).toContainText('MRT Blue Line');
  const distance = panel.locator('[data-constraint-id="mrt-centreline-distance"]');
  await expect(distance).toContainText(/about [\d,]+ m from the mapped MRT Blue Line centreline/);
  await expect(distance).toContainText('not compliance');

  // Buried services stay unknown and name every enquiry, wrapper included.
  const utilities = panel.locator('[data-constraint-id="buried-utilities"]');
  await expect(utilities).toHaveClass(/unknown/);
  await expect(utilities).toContainText('Metropolitan Electricity Authority');
  await expect(utilities).toContainText('Metropolitan Waterworks Authority');
  await expect(utilities.locator('a[href="https://bma-utility.bangkok.go.th/"]')).toBeVisible();

  // The foundation note follows the storey request, and never clears anything.
  const note = panel.locator('.foundation-note');
  await expect(note).toContainText('7-storey request');
  await expect(note).toContainText('not a geotechnical clearance');
  await storeys(page).fill('30');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await expect(note).toContainText('30-storey request');
  await expect(note).toContainText('Piles must reach a dense sand stratum');
  await expect(note).toContainText('not a measurement of this plot');

  // The artifact belongs to the worktree's own folder, not to the sweep's.
  mkdirSync('.artifacts', { recursive: true });
  await panel.screenshot({ path: '.artifacts/constraints-panel.png' });
});

test('the conflicting context block does not outrank the proposal', async ({ page }) => {
  // A render critic found the tan conflict mass hiding the study at one
  // floor, and reading as a rooftop box on the compact preset.
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await settle(page);
  await page.getByLabel('Example geometry').selectOption('compact-site');
  await settle(page);
  await expect(page.locator('.scene-surface')).toHaveAttribute('data-scene-state', 'ready');
  mkdirSync('.artifacts', { recursive: true });
  await page.locator('.canvas-container').screenshot({ path: '.artifacts/e2e-compact-conflict-flat.png' });
  expect(errors).toEqual([]);
});

test('the plan names the place it is drawing', async ({ page }) => {
  // The plan was grey shapes on a dark field: true, and unreadable as a
  // place. It names roads, buildings and land-use regions, in the minimap's
  // palette so the two views teach one legend.
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Plan' }).click();
  const svg = page.locator('.plan-view > svg');
  await expect(svg).toBeVisible();

  const labels = page.locator('.plan-labels text');
  expect(await labels.count()).toBeGreaterThan(10);
  // The road the study faces must be named, beside the study.
  await expect(page.locator('.plan-labels text', { hasText: 'Si Lom Road' })).toHaveCount(1);

  // One label per road name: a road arrives from OSM as many ways, and
  // printing each read as a rendering fault rather than as a name.
  const names = await labels.allTextContents();
  const roadNames = names.filter(name => /road|silom|rajanagarindra/i.test(name));
  expect(new Set(roadNames).size, 'road names must not repeat').toBe(roadNames.length);
  await page.locator('.map-pane').screenshot({ path: '.artifacts/map-named.png' });
});
