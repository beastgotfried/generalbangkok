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
