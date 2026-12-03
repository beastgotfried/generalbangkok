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
