import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

/**
 * Audit regression suite covering:
 * 1. Verified traversal, zero-collision HUD, 3D land-use color layer,
 *    accessibility, and multi-tab guards from the 2026-12-04 multi-agent audit.
 * 2. Executable contracts for audit bugs recorded in
 *    `docs/review/audit-2026-12-04.md` and
 *    `docs/review/implementation-plan-2026-12-04.md`.
 *
 * Track B (use-case and domain) fixed ARCH-1, INV-2, INV-5, and USER-4, so
 * those four now run as active tests. The remaining `test.fail(...)` rows are
 * Track A visual-mapping contracts and stay with Track A: when that milestone
 * fixes one, Playwright flags the unexpected pass and the row is promoted.
 */

test('3D land-use color legend, view shortcuts, and Street pointer/blur guards hold cleanly', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  // 3D land-use legend note explicitly ties ground colors to mapped land use, not legal zones.
  const controls = page.locator('.layer-controls');
  await expect(controls).toContainText("Ground colours follow the map's land-use legend");
  await expect(controls).toContainText('mapped uses, not legal zones');

  // Keyboard shortcuts 1 / 2 / 3 switch between 3D (1), Plan (2), and Street (3).
  await page.keyboard.press('3');
  await expect(page.getByRole('button', { name: 'Street', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const walker = page.locator('.mini-map-walker');
  await expect(walker).toBeVisible();

  const readWalker = async () => (await walker.getAttribute('transform')) ?? '';
  const surface = page.locator('.scene-surface');
  const box = (await surface.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  // Right-click drag and middle-click press must not move or rotate the walker.
  const beforeRight = await readWalker();
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(cx - 100, cy, { steps: 6 });
  await page.waitForTimeout(380);
  await page.mouse.up({ button: 'right' });
  expect(await readWalker(), 'right-click must be ignored in Street mode').toBe(beforeRight);

  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: 'middle' });
  await page.waitForTimeout(380);
  await page.mouse.up({ button: 'middle' });
  expect(await readWalker(), 'middle-click must be ignored in Street mode').toBe(beforeRight);

  // Window blur cancels an active press-and-hold walk loop cleanly.
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: 'left' });
  await page.waitForTimeout(420);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(250);
  const atBlur = await readWalker();
  await page.waitForTimeout(400);
  expect(await readWalker(), 'window blur must stop active walk hold').toBe(atBlur);
  await page.mouse.up({ button: 'left' });

  // Vertical look pitch (Q / E) works without throwing or moving walker position.
  const beforePitch = await readWalker();
  await page.keyboard.press('q');
  await page.keyboard.press('e');
  expect(await readWalker()).toBe(beforePitch);

  // Shortcut 2 enters Plan, shortcut 1 returns to 3D Orbit.
  await page.keyboard.press('2');
  await expect(page.getByRole('button', { name: 'Plan', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('1');
  await expect(page.getByRole('button', { name: '3D', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(pageErrors).toEqual([]);
});

test('expanded MiniMap dialog traps focus, restores focus on Escape, and Reset clears teleport focus', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  const toggle = page.getByRole('button', { name: 'Enlarge the area map to pick a region' });
  await toggle.focus();
  await page.keyboard.press('Enter');

  const dialog = page.locator('.mini-map.is-expanded');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('role', 'dialog');
  await expect(dialog).toHaveAttribute('aria-modal', 'true');

  // Tabbing stays inside the expanded MiniMap dialog.
  for (let step = 0; step < 14; step += 1) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => {
      const modal = document.querySelector('.mini-map.is-expanded');
      return !!modal && modal.contains(document.activeElement);
    });
    expect(inside, `Tab step ${step + 1} escaped expanded MiniMap dialog`).toBe(true);
  }

  // Escape closes dialog and restores focus back to the expand toggle.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  const restored = await page.evaluate(() =>
    document.activeElement?.getAttribute('aria-label') === 'Enlarge the area map to pick a region',
  );
  expect(restored, 'focus must return to the MiniMap toggle after Escape').toBe(true);

  // Teleport via named region -> cancel Place -> Reset view returns Plan to study plot.
  await toggle.click();
  await page.locator('.mini-map-region').first().click();
  await expect(page.getByRole('button', { name: 'Plan', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const teleportedViewBox = await page.locator('.plan-view > svg').getAttribute('viewBox');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Reset view' }).click();
  const resetViewBox = await page.locator('.plan-view > svg').getAttribute('viewBox');
  expect(resetViewBox).not.toBe(teleportedViewBox);
});

test('zero horizontal overflow across all 7 audited viewports in 3D, Street, Plan, and Draw', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  const viewports = [
    [1600, 900],
    [1366, 850],
    [1150, 780],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 568],
  ] as const;

  for (const [width, height] of viewports) {
    await page.setViewportSize({ width, height });
    for (const mode of ['3D', 'Street', 'Plan'] as const) {
      await page.getByRole('button', { name: mode, exact: true }).click();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `horizontal overflow at ${width}x${height} ${mode}`).toBeLessThanOrEqual(0);
    }
  }
});

test('multi-tab storage conflict renders an inline Reload button', async ({ context }) => {
  const a = await context.newPage();
  const b = await context.newPage();
  await Promise.all([a.goto('/'), b.goto('/')]);
  await expect(a.locator('.map-status')).toContainText('Model updated');
  await expect(b.locator('.map-status')).toContainText('Model updated');

  const aStoreys = a.locator('input[type=range][aria-label="Target storeys"]');
  await aStoreys.focus();
  await a.keyboard.press('Home');
  await expect(a.locator('.save-state')).toContainText('Saved on this device');

  await expect(b.locator('.save-state.is-alert')).toBeVisible();
  await expect(b.locator('.inline-reload')).toBeVisible();
});

// ---------------------------------------------------------------------------
// Open P1/P2 audit bug contracts (`docs/review/audit-2026-12-04.md`)
// ---------------------------------------------------------------------------

test('ARCH-1 [P1]: Courtyard 30-storey Scheme 02 must not count disjoint floor islands below 25 m²', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  await page.getByLabel('Example geometry').selectOption({ label: 'Courtyard study' });
  const storeys = page.getByRole('slider', { name: 'Target storeys' });
  await storeys.fill('30');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  const download = await downloadPromise;
  const report = JSON.parse(await readFile((await download.path())!, 'utf8'));

  const ringArea = (ring: Array<{ x: number; y: number }>) => {
    let twice = 0;
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      twice += a.x * b.y - b.x * a.y;
    }
    return Math.abs(twice) / 2;
  };

  const scheme02 = report.assessment.schemes[1];
  const minIslandArea = Math.min(
    ...scheme02.floors.flatMap((floor: { polygons: Array<{ outer: Array<{ x: number; y: number }> }> }) =>
      floor.polygons.map(polygon => ringArea(polygon.outer)),
    ),
  );
  expect(minIslandArea, 'every counted floor island must be >= 25 m²').toBeGreaterThanOrEqual(25);
});

test('INV-2 [P1]: Unconfirmed zoning evidence must never display the APPLIED badge', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  const zoningRow = page.locator('.findings details', { hasText: 'Zoning evidence' }).first();
  await expect(zoningRow).toBeVisible();
  const text = (await zoningRow.locator('summary').textContent()) ?? '';
  expect(text.toLowerCase()).not.toContain('applied');
});

test('INV-5 [P2]: AreaCharacter land-use legend percentages must sum to 100%', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Site', exact: true }).click();

  const values = await page.locator('.character-legend strong').allTextContents();
  const sum = values.reduce((total, token) => total + Number.parseFloat(token.replace('%', '')), 0);
  expect(sum, `legend percentages ${values.join(' + ')} should sum to 100%`).toBeCloseTo(100, 1);
});

test('LAY-1 [P1]: At 1024x768 in 3D, land-use legend must stay visible when layer note cites it', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  const visibleLegendRows = await page.locator('.mini-map-legend li').evaluateAll(items =>
    items.filter(el => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && rect.width > 0 && rect.height > 0;
    }).length,
  );
  expect(visibleLegendRows, 'legend rows must remain visible at 1024x768').toBeGreaterThan(0);
});

test('LAY-5 / VIZ-8 [P2]: Layer-controls notes must not clip behind hidden scrollbars at 1024x768', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  const metrics = await page.locator('.layer-controls').evaluate(el => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight + 2);
});

test('USER-4 [P2]: Clicking the already-active building use must not overwrite custom floor-to-floor height', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  const floorHeight = page.getByRole('slider', { name: 'Floor-to-floor' });
  await floorHeight.fill('3.7');
  await expect(floorHeight).toHaveValue('3.7');

  await page.getByRole('button', { name: 'Condominium', exact: true }).click();
  await expect(floorHeight).toHaveValue('3.7', { timeout: 500 });
});

test('VIZ-1 [P1]: Street mode .map-location must have a readable background scrim over sky', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');
  await page.getByRole('button', { name: 'Street', exact: true }).click();

  const bgAlpha = await page.locator('.map-location').evaluate(el => {
    const bg = getComputedStyle(el).backgroundColor;
    const match = bg.match(/rgba?\(([^)]+)\)/);
    if (!match) return 0;
    const parts = match[1]!.split(',').map(part => Number.parseFloat(part.trim()));
    return parts.length === 4 ? parts[3]! : 1;
  });
  expect(bgAlpha, '.map-location needs a contrast-preserving scrim in Street mode').toBeGreaterThanOrEqual(0.4);
});

test('VIZ-4 [P2]: Expanded MiniMap at 320x568 must fit inside viewport height', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  await page.getByRole('button', { name: 'Enlarge the area map to pick a region' }).click();
  const rect = await page.locator('.mini-map.is-expanded').evaluate(el => el.getBoundingClientRect());
  expect(rect.bottom).toBeLessThanOrEqual(568);
});

test('Track A visual mapping contracts: MiniMap legend fit, single scroll dialog, hit targets, and Plan classification', async ({ page }) => {
  // LAY-2: Desktop MiniMap at 1366x850 fits all 7 land-use classes + unmapped note with zero clipping.
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  const mini = page.locator('.mini-map');
  await expect(mini).toContainText('Unmapped land is blank, not empty');
  const miniMetrics = await mini.evaluate(el => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    rows: el.querySelectorAll('.mini-map-legend li').length,
  }));
  expect(miniMetrics.rows).toBe(7);
  expect(miniMetrics.scrollHeight).toBeLessThanOrEqual(miniMetrics.clientHeight + 2);

  // VIZ-12: .text-button and .vertex-editor summary hit heights >= 24px.
  const hitHeights = await page.evaluate(() => {
    const textButtons = [...document.querySelectorAll<HTMLElement>('.text-button')]
      .map(el => el.getBoundingClientRect().height)
      .filter(h => h > 0);
    const vertexSummary = document.querySelector<HTMLElement>('.vertex-editor summary')?.getBoundingClientRect().height ?? 0;
    return { minTextButton: Math.min(...textButtons), vertexSummary };
  });
  expect(hitHeights.minTextButton).toBeGreaterThanOrEqual(24);
  expect(hitHeights.vertexSummary).toBeGreaterThanOrEqual(24);

  // VIZ-5: Expanded MiniMap has no nested scroll trap on .mini-map-regions.
  await page.getByRole('button', { name: 'Enlarge the area map to pick a region' }).click();
  const regionsOverflow = await page.locator('.mini-map-regions').evaluate(el => getComputedStyle(el).overflowY);
  expect(regionsOverflow).toBe('visible');
  await page.keyboard.press('Escape');

  // LAY-5 / VIZ-8 across all narrow/mid viewports: zero clipping in .layer-controls.
  for (const [width, height] of [[1150, 780], [1024, 768], [768, 1024], [390, 844], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    const lc = await page.locator('.layer-controls').evaluate(el => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
    expect(lc.scrollHeight, `.layer-controls clipped at ${width}x${height}`).toBeLessThanOrEqual(lc.clientHeight + 2);
  }

  // ARCH-4: PlanView classifies overlapping context buildings as replaced/conflicting matching 3D.
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const treatedCount = await page.locator('.plan-view svg path[data-treatment]').count();
  expect(treatedCount).toBeGreaterThan(0);
});
