import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('a study evaluates, changes use, persists, and exports the same floor ledger', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await expect(page.locator('.scheme-choice')).toHaveCount(2);
  await expect(page.locator('.verdict-note')).toContainText('Evidence incomplete');
  await page.getByRole('button', { name: 'Office', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Office', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await expect(page.locator('.save-state')).toContainText('Saved on this device');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Office', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  const download = await downloadPromise;
  const report = JSON.parse(await readFile((await download.path())!, 'utf8'));
  expect(report.scenario.program.use).toBe('office');
  expect(report.scenario.zoneEvidence).toBe('unknown');
  expect(report.assessment.verdict).toBe('indeterminate');
  expect(report.assessment.schemes.length).toBe(2);
  for (const scheme of report.assessment.schemes) {
    const sum = scheme.floors.reduce((total: number, floor: { areaM2: number }) => total + floor.areaM2, 0);
    expect(scheme.metrics.grossFloorAreaM2).toBeCloseTo(sum, 6);
  }
  expect(errors).toEqual([]);
});

test('rapid program changes export only the latest request', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  const input = page.getByRole('slider', { name: 'Target storeys' });
  await input.focus();
  await input.press('End');
  await input.press('Home');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  const download = await downloadPromise;
  const report = JSON.parse(await readFile((await download.path())!, 'utf8'));
  expect(report.scenario.program.targetFloors).toBe(1);
  expect(report.assessment.schemes.every((scheme: { metrics: { floors: number } }) => scheme.metrics.floors <= 1)).toBe(true);
});

test('drawing an invalid boundary produces a visible error and reset recovers', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Draw a new boundary' }).click();
  const svg = page.locator('.plan-view > svg');
  const box = (await svg.boundingBox())!;
  // Bow-tie geometry crosses itself. The UI must preserve the edit and show the error.
  for (const [x, y] of [[0.38, 0.4], [0.6, 0.6], [0.38, 0.6], [0.6, 0.4]]) {
    await svg.click({ position: { x: box.width * x!, y: box.height * y! } });
  }
  await page.getByRole('button', { name: 'Finish', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Unable to evaluate this study');
  await expect(page.getByRole('button', { name: 'Export JSON' })).toBeDisabled();
  await page.getByRole('button', { name: 'Reset this study' }).click();
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await expect(page.getByRole('button', { name: 'Export JSON' })).toBeEnabled();
});

test('malformed storage and a narrow viewport keep the workspace usable', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sitelens.study.v1', '{malformed'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(page.locator('.plan-view > svg')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Sources', exact: true }).click();
  await expect(page.getByText('Every input has a source.')).toBeVisible();
});

test('the product stays scoped to the Silom context', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Silom');
  await expect(page.locator('.study-heading')).toContainText('Bang Rak');
  await expect(page.getByText('Silom study area · synthetic boundaries, unverified zoning')).toBeVisible();
  await expect(page.getByLabel('Context dataset')).toHaveCount(0);
});

test('the floor ledger column equals the headline it explains', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  // Keep decimal points: stripping them turns "1620.8" into 16208 and the
  // assertion would fail for the wrong reason.
  const value = (text: string) => Number(text.replace(/[^\d.]/g, ''));
  const headline = value((await page.locator('.gfa-total strong').textContent())!);

  await page.locator('.floor-ledger summary').click();
  const rows = await page.locator('.floor-ledger tbody tr td:last-child').allTextContents();
  const total = value((await page.locator('.floor-ledger tfoot td').textContent())!);
  const summed = Number(rows.reduce((sum, cell) => sum + value(cell), 0).toFixed(6));

  // A ledger exists so a reader can check the headline. All three must agree.
  expect(summed, `rows ${rows.join(' + ')}`).toBe(total);
  expect(total).toBe(headline);
});

test('the error panel does not swallow the redraw it asks for', async ({ page }) => {
  // A destructive QA pass drew a bow-tie, then redrew: the alert panel sat over
  // the plan and absorbed 30 of 50 boundary clicks in silence.
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Draw a new boundary' }).click();
  const svg = page.locator('.plan-view > svg');
  const box = (await svg.boundingBox())!;
  for (const [x, y] of [[0.38, 0.4], [0.6, 0.6], [0.38, 0.6], [0.6, 0.4]]) {
    await svg.click({ position: { x: box.width * x!, y: box.height * y! } });
  }
  await page.getByRole('button', { name: 'Finish', exact: true }).click();
  const panel = page.locator('.map-error');
  await expect(panel).toContainText('Unable to evaluate this study');

  // Redraw, and aim one vertex at the middle of the panel itself.
  await page.getByRole('button', { name: 'Draw a new boundary' }).click();
  const panelBox = (await panel.boundingBox())!;
  await svg.click({ position: { x: box.width * 0.42, y: box.height * 0.3 } });
  await svg.click({ position: { x: box.width * 0.54, y: box.height * 0.3 } });
  await page.mouse.click(panelBox.x + panelBox.width / 2, panelBox.y + panelBox.height / 2);
  // Three vertices means the click over the panel reached the plan beneath it.
  await expect(page.locator('.drawing-toolbar')).toContainText('3 vertices');

  // And the panel's own button still works.
  await page.getByRole('button', { name: 'Inspect the plan' }).click();
  await expect(page.locator('.drawing-toolbar')).toBeVisible();
});

test('a storey target the site cannot carry is stated, not passed off as a tick', async ({ page }) => {
  // The architect persona asked for 30 storeys, got 7, and was shown
  // "Rendered floor count 7 <= 30 MODEL PASS" with nothing else said.
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  const storeys = page.locator('input[type=range][aria-label="Target storeys"]');
  await storeys.focus();
  await page.keyboard.press('End');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  const requested = Number(await storeys.inputValue());
  const shortfall = page.locator('.shortfall');
  await expect(shortfall).toBeVisible();
  await expect(shortfall).toContainText(`You asked for ${requested} storeys`);
  // It must name the rule that bound the height, not just the arithmetic.
  await expect(shortfall).toContainText(/road|height cap|engine evaluates/i);

  // And the checklist row must agree rather than showing a green tick.
  await page.locator('.model-checks > summary').click();
  const row = page.locator('.finding', { hasText: 'Rendered floor count' });
  await expect(row).not.toContainText('MODEL PASS');
});

test('a saved study that could not be restored is not destroyed', async ({ page }) => {
  // The warning showed for 7 ms, then the default study overwrote the payload
  // and the header read "Saved on this device".
  await page.addInitScript(() => {
    localStorage.setItem('sitelens.study.v1:bang-rak-silom', '{');
  });
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await expect(page.locator('.save-state')).toContainText('could not be restored');

  // The rejected bytes must still be there a second later, not replaced.
  await page.waitForTimeout(1200);
  await expect(page.locator('.save-state')).toContainText('could not be restored');
  const stored = await page.evaluate(() => localStorage.getItem('sitelens.study.v1:bang-rak-silom'));
  expect(stored).toBe('{');

  // Only a deliberate edit may overwrite it.
  await page.getByRole('button', { name: 'Office', exact: true }).click();
  await expect(page.locator('.save-state')).toContainText('Saved on this device');
  expect(await page.evaluate(() => localStorage.getItem('sitelens.study.v1:bang-rak-silom'))).not.toBe('{');
});

test('a study that does not evaluate does not report a clean save', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Draw a new boundary' }).click();
  const svg = page.locator('.plan-view > svg');
  const box = (await svg.boundingBox())!;
  for (const [x, y] of [[0.38, 0.4], [0.6, 0.6], [0.38, 0.6], [0.6, 0.4]]) {
    await svg.click({ position: { x: box.width * x!, y: box.height * y! } });
  }
  await page.getByRole('button', { name: 'Finish', exact: true }).click();
  await expect(page.locator('.map-status')).toContainText('needs attention');
  await expect(page.locator('.save-state')).toContainText('needs attention');
});

test('the concept a reader selects survives a reload', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await expect(page.locator('.assessment-heading h2')).toHaveText('Broad footprint');
  await page.locator('.scheme-choice').nth(1).click();
  await expect(page.locator('.assessment-heading h2')).toHaveText('Slender footprint');
  await expect(page.locator('.save-state')).toContainText('Saved on this device');
  await page.reload();
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await expect(page.locator('.assessment-heading h2')).toHaveText('Slender footprint');
  await expect(page.locator('.scheme-choice').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.scheme-choice').nth(0)).toHaveAttribute('aria-pressed', 'false');
});

test('a stored concept index past the concept list falls back to the first', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.locator('.scheme-choice').nth(1).click();
  await expect(page.locator('.save-state')).toContainText('Saved on this device');
  // Fresh load, so nothing is flushed on the way out and the sabotage below survives.
  await page.reload();
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await expect(page.locator('.assessment-heading h2')).toHaveText('Slender footprint');
  // Make the stored index point past any concept list this study can produce.
  await page.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem('sitelens.study.v1:bang-rak-silom')!);
    stored.schemeIndex = 99;
    localStorage.setItem('sitelens.study.v1:bang-rak-silom', JSON.stringify(stored));
  });
  await page.reload();
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await expect(page.locator('.assessment-heading h2')).toHaveText('Broad footprint');
  await expect(page.locator('.scheme-choice').nth(0)).toHaveAttribute('aria-pressed', 'true');
  // The fallback is written back, so the stale index cannot come back.
  await expect(page.locator('.save-state')).toContainText('Saved on this device');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('sitelens.study.v1:bang-rak-silom')!));
  expect(stored.schemeIndex).toBe(0);
});

test('a newer study saved in another tab is announced, not silently replaced', async ({ context }) => {
  const errors: string[] = [];
  const a = await context.newPage();
  const b = await context.newPage();
  a.on('pageerror', error => errors.push(error.message));
  b.on('pageerror', error => errors.push(error.message));
  await Promise.all([a.goto('/'), b.goto('/')]);
  await expect(a.locator('.map-status')).toContainText('Model updated');
  await expect(b.locator('.map-status')).toContainText('Model updated');
  const aStoreys = a.locator('input[type=range][aria-label="Target storeys"]');
  const bStoreys = b.locator('input[type=range][aria-label="Target storeys"]');

  // Tab A changes the study and saves it.
  await aStoreys.focus();
  await a.keyboard.press('Home');
  await expect(a.locator('.save-state')).toContainText('Saved on this device');
  // Tab B was open throughout and must be told, not silently matched.
  await expect(b.locator('.save-state')).toContainText('This study changed in another tab');
  expect(Number(await bStoreys.inputValue())).toBe(7);
  // Reloading B loads the newer study; B itself had changed nothing.
  await b.reload();
  await expect(b.locator('.map-status')).toContainText('Model updated');
  expect(Number(await bStoreys.inputValue())).toBe(1);
  // A reader who keeps editing in B replaces the other version only after
  // reading the notice; tab A must keep its own values and be told in turn.
  await b.getByRole('button', { name: 'Office', exact: true }).click();
  await expect(b.locator('.save-state')).toContainText('Saved on this device');
  await expect(a.locator('.save-state')).toContainText('This study changed in another tab');
  expect(Number(await aStoreys.inputValue())).toBe(1);
  expect(errors).toEqual([]);
});

test('placing mode leaves vertex drag, click-to-add, and pan doing their own jobs', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Place a plot here' }).click();
  await expect(page.locator('.plan-view.is-placing')).toBeVisible();
  const svg = page.locator('.plan-view > svg');

  // Two-finger slide still rides the wheel channel while placing.
  const before = await svg.getAttribute('viewBox');
  await svg.hover();
  await page.mouse.wheel(120, 90);
  await expect.poll(async () => await svg.getAttribute('viewBox')).not.toBe(before);

  // A one-finger drag on a vertex still reshapes the study and must not
  // place a new plot under the hand; the click that ends the drag is
  // swallowed by the moved guard while the handle keeps its own channel.
  const handle = page.locator('.plot-handle').first();
  const handleBox = (await handle.boundingBox())!;
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + handleBox.width / 2 + 30, handleBox.y + handleBox.height / 2 + 20, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('.plot-handle')).toHaveCount(4);
  await expect(page.locator('.plan-view.is-placing')).toBeVisible();
  await expect(page.locator('.save-state')).toContainText('Saved on this device');

  // Escape is the way out; the mode ends with the study intact.
  await svg.press('Escape');
  await expect(page.locator('.plan-view')).not.toHaveClass(/is-placing/);
  await expect(page.locator('.map-status')).toContainText('Model updated');
});

test('a map click places road-oriented study-sized plot, or a visible refusal at a road', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const svg = page.locator('.plan-view > svg');
  const handlesBefore = await page.locator('.plot-handle').count();

  // A point on the facing road polyline, in screen coordinates. Points on
  // other geometry are found through the polyline's own segments, so the
  // click is a real carriageway point, not a guess.
  const facingPoint = async (offsetM: number, side: number) => page.evaluate(({ offsetM, side }) => {
    const svg = document.querySelector('.plan-view > svg') as SVGSVGElement | null;
    const road = svg?.querySelector('polyline[stroke="#e8b779"]') as SVGPolylineElement | null;
    if (!svg || !road || road.points.length < 2) return null;
    const matrix = svg.getScreenCTM();
    const rect = svg.getBoundingClientRect();
    for (let index = 0; index + 1 < road.points.length; index++) {
      const a = road.points[index]!;
      const b = road.points[index + 1]!;
      const dx = b.x - a.x; const dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (length < 1) continue;
      const midX = (a.x + b.x) / 2; const midY = (a.y + b.y) / 2;
      const nx = -dy / length * offsetM * side; const ny = dx / length * offsetM * side;
      const qx = midX + nx; const qy = midY + ny;
      if (!matrix) return null;
      const sx = matrix.a * qx + matrix.c * qy + matrix.e;
      const sy = matrix.b * qx + matrix.d * qy + matrix.f;
      const x = sx - rect.left; const y = sy - rect.top;
      // Keep away from the map overlays and the edge; the central band of the
      // plan is what the mode is for.
      if (x > rect.width * 0.2 && x < rect.width * 0.8 && y > rect.height * 0.25 && y < rect.height * 0.75) return { x, y };
    }
    return null;
  }, { offsetM, side });

  // Entering the mode deliberately, then a carriageway click: the refusal is
  // spoken in the toolbar and nothing is placed.
  await page.getByRole('button', { name: 'Place a plot here' }).click();
  await expect(page.locator('.plan-view.is-placing')).toBeVisible();
  const onRoad = await facingPoint(0, 1);
  expect(onRoad, 'a facing-road point inside the plan viewport').not.toBeNull();
  await svg.click({ position: onRoad! });
  await expect(page.locator('.placing-warning')).toContainText('carriageway');
  await expect(page.locator('.plot-handle')).toHaveCount(handlesBefore);
  await expect(page.locator('.plan-view.is-placing')).toBeVisible();
  await page.screenshot({ path: '.artifacts/30-place-plot-refusal.png' });
  await svg.press('Escape');
  await expect(page.locator('.plan-view')).not.toHaveClass(/is-placing/);

  // A fresh entry, then a click clear of the carriageway. Offsets sweep both
  // sides of the road so a refusal at one candidate spot cannot end the flow.
  await page.getByRole('button', { name: 'Place a plot here' }).click();
  let placed = false;
  for (const offsetM of [60, -60, 90, -90, 120, -120, 150, -150]) {
    const point = await facingPoint(offsetM, offsetM > 0 ? 1 : -1);
    if (!point) continue;
    await svg.click({ position: point });
    await page.waitForTimeout(150);
    if (!(await page.locator('.plan-view').evaluate(el => el.classList.contains('is-placing')))) { placed = true; break; }
  }
  expect(placed, 'one of the swept points carried a plot into the plan').toBe(true);
  await page.screenshot({ path: '.artifacts/31-place-plot-placed.png' });

  // The placed plot is a fresh 4-vertex study boundary of example-plot size,
  // it evaluates, and its vertices drag exactly like a drawn boundary's.
  await expect(page.locator('.plot-handle')).toHaveCount(4);
  await expect(page.locator('.map-status')).toContainText('Model updated');
  const areaText = await page.locator('.plot-metrics strong').first().textContent();
  const areaM2 = Number(areaText!.replace(/[^\d.]/g, ''));
  expect(areaM2).toBeGreaterThan(1500);
  expect(areaM2).toBeLessThan(3500);
  await expect(page.locator('.vertex-editor summary')).toContainText('4 points');
  const handle = page.locator('.plot-handle').first();
  const handleBox = (await handle.boundingBox())!;
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + handleBox.width / 2 + 20, handleBox.y + handleBox.height / 2 + 10, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await expect(page.locator('.save-state')).toContainText('Saved on this device');
  const resizedArea = Number((await page.locator('.plot-metrics strong').first().textContent())!.replace(/[^\d.]/g, ''));
  expect(resizedArea).not.toBe(areaM2);
  await page.screenshot({ path: '.artifacts/32-place-plot-dragged.png' });
  expect(errors).toEqual([]);
});

test('a region picked off the enlarged area map moves the plan and arms placing', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  // Read the plan's frame before the move, so "it teleported" is a measured
  // change of viewport rather than a mode switch that looks like one.
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const viewBox = () => page.locator('.plan-view > svg').getAttribute('viewBox');
  const before = await viewBox();

  // The small map is a locator, not a target: at 164 px a reader cannot aim
  // at a block. Enlarging is what makes picking a region honest.
  await expect(page.locator('.mini-map.is-expanded')).toHaveCount(0);
  await page.getByRole('button', { name: 'Enlarge the area map to pick a region' }).click();
  const expanded = page.locator('.mini-map.is-expanded');
  await expect(expanded).toBeVisible();

  const region = expanded.locator('.mini-map-region').first();
  const regionName = (await region.textContent())?.trim() ?? '';
  expect(regionName.length).toBeGreaterThan(0);
  await region.click();

  // Picking a region states an intent to work there. Both halves of that are
  // enforced here: the plan opens, and placing is already armed, so the very
  // next click puts a plot down rather than hunting for a button.
  await expect(page.getByRole('button', { name: 'Plan', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.placing-toolbar')).toContainText('Moved to');
  await expect(page.locator('.plan-view.is-placing')).toBeVisible();
  // The enlarged map closes behind the pick; leaving it open covers the plan
  // the reader was just sent to.
  await expect(page.locator('.mini-map.is-expanded')).toHaveCount(0);

  const after = await viewBox();
  expect(after, 'the plan must actually move, not just change mode').not.toBe(before);

  // One click in the arrival region, and the study moves there or the refusal
  // is spoken. Either way the reader is never left without an answer.
  const box = (await page.locator('.plan-view > svg').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('.placing-toolbar, .plot-handle').first()).toBeVisible();
  expect(errors, errors.join('\n')).toEqual([]);
});

test('the surroundings panel separates residential from commercial, and tracks the program', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Site', exact: true }).click();

  // The land-use layer was drawn on both maps and read nowhere. Silom is a
  // trading district, and the panel has to be able to say so.
  const panel = page.locator('.area-character');
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute('data-character', 'commercial');
  await expect(panel).toContainText('Mostly commercial');
  await expect(panel.locator('.character-half[data-side="residential"]')).toContainText('%');
  await expect(panel.locator('.character-half[data-side="commercial"]')).toContainText('%');

  // Unmapped land is most of Silom. Hiding it would rebase every share onto
  // the tagged blocks and turn a handful of them into a whole neighbourhood.
  await expect(panel.locator('.character-legend')).toContainText('Unmapped');

  // The default program is homes, in a commercial block: that is a prompt the
  // reader should get, and it must move when the program moves.
  await expect(panel.locator('.character-fit')).toContainText('Homes proposed');
  await page.getByRole('button', { name: 'Office' }).click();
  await expect(panel.locator('.character-fit')).toContainText('matches the program');

  // A neighbour is not a regulator: nothing here may read as a legal result.
  const fit = (await panel.locator('.character-fit').textContent()) ?? '';
  expect(fit).not.toMatch(/fail|breach|violat|non-?compliant/i);
});

test('the flat ground is declared an assumption, not left unsaid', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Constraints', exact: true }).click();
  // The 3D ground is one flat plane. Every other assumption in this product
  // is written down; this was the one a reader could only discover by
  // mistaking it for a measurement.
  const entry = page.locator('[data-constraint-id="ground-elevation"]');
  await entry.scrollIntoViewIfNeeded();
  await expect(entry).toBeVisible();
  await expect(entry).toHaveClass(/assumed/);
  await expect(entry).toContainText('Ground surface and site levels');
  await expect(entry).toContainText('one flat plane');
  await expect(entry).toContainText('No terrain model');
  // An assumption with nothing that supersedes it is a dead end.
  await expect(entry).toContainText('Topographic survey');
});

test('HUD overlays have zero collisions across desktop, tablet, and mobile viewports', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  const checkNoCollisions = async (label: string) => {
    const collisions = await page.evaluate(() => {
      const selectors = [
        '.map-topbar',
        '.map-location',
        '.layer-controls',
        '.mini-map',
        '.street-hud',
        '.map-status',
        '.plan-zoom',
        '.map-bottom',
      ];
      const boxes: Array<{ name: string; rect: DOMRect }> = [];
      for (const sel of selectors) {
        const el = document.querySelector<HTMLElement>(sel);
        if (!el) continue;
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        boxes.push({ name: sel, rect });
      }
      const overlaps: string[] = [];
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i]!;
          const b = boxes[j]!;
          const ix = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
          const iy = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
          if (ix > 0.5 && iy > 0.5) {
            overlaps.push(`${a.name} x ${b.name} (${ix.toFixed(1)}x${iy.toFixed(1)}px)`);
          }
        }
      }
      return overlaps;
    });
    expect(collisions, `overlay collisions at ${label}`).toEqual([]);
  };

  for (const [width, height] of [
    [1600, 900],
    [1366, 850],
    [1150, 780],
    [1024, 768],
    [390, 844],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.getByRole('button', { name: '3D', exact: true }).click();
    await checkNoCollisions(`${width}x${height} 3D`);
    await page.getByRole('button', { name: 'Street', exact: true }).click();
    await checkNoCollisions(`${width}x${height} Street`);
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
    await checkNoCollisions(`${width}x${height} Plan`);
  }
});

test('plan scale bar stays pinned during pan and expanded minimap closes on Escape', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  // Expanded minimap closes on Escape.
  await page.getByRole('button', { name: 'Enlarge the area map to pick a region' }).click();
  await expect(page.locator('.mini-map.is-expanded')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.mini-map.is-expanded')).toHaveCount(0);

  // Plan scale bar stays inside SVG bounds after panning.
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const svg = page.locator('.plan-view > svg');
  const scale = page.locator('.plan-scale');
  await expect(scale).toBeVisible();
  const before = (await scale.boundingBox())!;
  const svgBox = (await svg.boundingBox())!;
  await page.mouse.move(svgBox.x + svgBox.width / 2, svgBox.y + svgBox.height / 2);
  await page.mouse.wheel(320, 240);
  await page.waitForTimeout(150);
  const after = (await scale.boundingBox())!;
  expect(Math.abs(after.x - before.x)).toBeLessThan(2);
  expect(Math.abs(after.y - before.y)).toBeLessThan(2);
});

test('mobility ergonomics: single Backspace undo, Escape isolation, collapsed minimap expand, and study undo/redo', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  // Clicking collapsed minimap expands it without leaving 3D view.
  await page.locator('.mini-map > svg').click();
  await expect(page.locator('.mini-map.is-expanded')).toBeVisible();
  await expect(page.getByRole('button', { name: '3D', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('.mini-map.is-expanded')).toHaveCount(0);

  // Study-level Undo/Redo reverses a program change.
  await page.getByRole('button', { name: 'Office', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Office', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Undo last study edit' }).click();
  await expect(page.getByRole('button', { name: 'Condominium', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Redo study edit' }).click();
  await expect(page.getByRole('button', { name: 'Office', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // Plan draw: Backspace deletes exactly one vertex, and Escape on expanded minimap does not cancel drawing.
  await page.getByRole('button', { name: 'Draw a new boundary' }).click();
  const svg = page.locator('.plan-view > svg');
  const box = (await svg.boundingBox())!;
  await svg.click({ position: { x: box.width * 0.42, y: box.height * 0.42 } });
  await svg.click({ position: { x: box.width * 0.56, y: box.height * 0.42 } });
  await svg.click({ position: { x: box.width * 0.56, y: box.height * 0.56 } });
  await expect(page.locator('.drawing-toolbar')).toContainText('3 vertices');
  await page.keyboard.press('Backspace');
  await expect(page.locator('.drawing-toolbar')).toContainText('2 vertices');

  // Open expanded minimap during draw, press Escape -> minimap closes while draw stays active with 2 vertices.
  await page.getByRole('button', { name: 'Enlarge the area map to pick a region' }).click();
  await expect(page.locator('.mini-map.is-expanded')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.mini-map.is-expanded')).toHaveCount(0);
  await expect(page.locator('.drawing-toolbar')).toContainText('2 vertices');
});
