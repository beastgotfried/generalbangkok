import { mkdirSync, copyFileSync } from 'node:fs';
import { test, type Page } from '@playwright/test';

const DIR = 'test-results/qa/render';
const MIRROR = '/tmp/qa-evidence-live';

const settle = async (page: Page, ms = 700) => {
  await page.locator('.map-status').filter({ hasText: 'Model updated' }).waitFor();
  await page.waitForTimeout(ms);
};

/** Capture to the review path and to a mirror, so a parallel run cannot erase the evidence. */
const shot = async (page: Page, name: string, clip?: { x: number; y: number; width: number; height: number }) => {
  mkdirSync(DIR, { recursive: true });
  mkdirSync(MIRROR, { recursive: true });
  const path = `${DIR}/${name}.png`;
  await page.screenshot({ path, ...(clip ? { clip } : {}) });
  copyFileSync(path, `${MIRROR}/${name}.png`);
  console.log(`shot ${name}`);
};

const shotCanvas = async (page: Page, name: string) => {
  mkdirSync(DIR, { recursive: true });
  mkdirSync(MIRROR, { recursive: true });
  const path = `${DIR}/${name}.png`;
  await page.locator('.canvas-container').screenshot({ path });
  copyFileSync(path, `${MIRROR}/${name}.png`);
  console.log(`shot-canvas ${name}`);
};

const shotMiniMap = async (page: Page, name: string) => {
  const path = `${DIR}/${name}.png`;
  await page.locator('.mini-map').screenshot({ path });
  copyFileSync(path, `${MIRROR}/${name}.png`);
  console.log(`shot-minimap ${name}`);
};

/** Orbit by dragging on open canvas, away from the overlay panels. */
const orbit = async (page: Page, dx: number, dy: number) => {
  const box = await page.locator('.canvas-container').boundingBox();
  if (!box) throw new Error('no canvas box');
  const x = box.x + box.width * 0.62;
  const y = box.y + box.height * 0.34;
  await page.mouse.move(x, y);
  await page.mouse.down();
  const steps = 14;
  for (let i = 1; i <= steps; i += 1) {
    await page.mouse.move(x + (dx * i) / steps, y + (dy * i) / steps);
  }
  await page.mouse.up();
  await page.waitForTimeout(700);
};

const dolly = async (page: Page, notches: number) => {
  const box = await page.locator('.canvas-container').boundingBox();
  if (!box) throw new Error('no canvas box');
  await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.34);
  for (let i = 0; i < Math.abs(notches); i += 1) {
    await page.mouse.wheel(0, notches < 0 ? -220 : 220);
    await page.waitForTimeout(110);
  }
  await page.waitForTimeout(750);
};

const setView = async (page: Page, label: '3D' | 'Plan' | 'Street') => {
  await page.getByRole('group', { name: 'Visualization mode' }).getByRole('button', { name: label }).click();
  await page.waitForTimeout(1200);
};

const resetCamera = async (page: Page) => {
  await page.getByRole('button', { name: 'Reset view' }).click();
  await page.waitForTimeout(950);
};

const pickPreset = async (page: Page, index: number) => {
  await page.getByLabel('Example geometry').selectOption({ index });
  await settle(page, 950);
};

const storeysSlider = (page: Page) => page.getByRole('slider', { name: 'Target storeys' });

const turn = async (page: Page, presses: number, key = 'ArrowLeft') => {
  for (let i = 0; i < presses; i += 1) await page.keyboard.press(key);
  await page.waitForTimeout(700);
};

const walk = async (page: Page, presses: number, stride = false) => {
  if (stride) await page.keyboard.down('Shift');
  for (let i = 0; i < presses; i += 1) await page.keyboard.press('ArrowUp');
  if (stride) await page.keyboard.up('Shift');
  await page.waitForTimeout(750);
};

test('render walkthrough', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('pageerror', error => consoleErrors.push(`pageerror: ${error.message}`));

  await page.goto('/');
  await settle(page, 1800);

  console.log('PRESETS ' + JSON.stringify(await page.getByLabel('Example geometry').locator('option').allInnerTexts()));

  // --- A. Aerial sweep: six azimuths at the default distance ----------------
  await resetCamera(page);
  await shot(page, '01-aerial-default');
  await shotCanvas(page, '02-aerial-canvas');

  for (let i = 1; i <= 5; i += 1) {
    await orbit(page, 130, 0);
    await shot(page, `03-aerial-az-${i}`);
  }

  // --- B. Vertical sweep: aerial to grazing at one azimuth -------------------
  await resetCamera(page);
  await dolly(page, -20);
  await shot(page, '04-dolly-near');
  await orbit(page, 0, -90);
  await shot(page, '05-grazing-near');
  await orbit(page, 0, -70);
  await shot(page, '06-grazing-lower');
  await dolly(page, -20);
  await shot(page, '07-extreme-close-grazing');
  await dolly(page, 40);
  await shot(page, '08-extreme-far');
  await orbit(page, 160, 0);
  await shot(page, '09-far-az2');
  await resetCamera(page);
  await dolly(page, 40);
  await shot(page, '10-far-az-default');

  // --- C. Study close-ups from four sides ----------------------------------
  await resetCamera(page);
  for (let i = 0; i < 4; i += 1) {
    await dolly(page, -20);
    await orbit(page, 130, 0);
    await shot(page, `11-closeup-side-${i}`);
  }

  // --- D. Layer isolation ---------------------------------------------------
  await resetCamera(page);
  await page.getByRole('checkbox', { name: 'Existing context' }).uncheck();
  await page.waitForTimeout(750);
  await shot(page, '12-context-off');
  await orbit(page, 130, 0);
  await shot(page, '13-context-off-az2');
  await dolly(page, -14);
  await shot(page, '14-context-off-near');
  await page.getByRole('checkbox', { name: 'Existing context' }).check();
  await page.getByRole('checkbox', { name: 'Height envelope' }).uncheck();
  await page.waitForTimeout(700);
  await shot(page, '15-envelope-off');
  await dolly(page, -10);
  await shot(page, '16-envelope-off-near');
  await page.getByRole('checkbox', { name: 'Height envelope' }).check();
  await page.waitForTimeout(600);

  // --- E. Presets -----------------------------------------------------------
  await resetCamera(page);
  await pickPreset(page, 1);
  await shot(page, '17-preset-study-boundary');
  await orbit(page, 130, 0);
  await dolly(page, -8);
  await shot(page, '18-preset-study-near');

  await resetCamera(page);
  await pickPreset(page, 2);
  await shot(page, '19-preset-courtyard');
  await dolly(page, -10);
  await shot(page, '20-preset-courtyard-near');
  await orbit(page, 150, 30);
  await shot(page, '21-preset-courtyard-orbit');

  await resetCamera(page);
  await pickPreset(page, 3);
  await shot(page, '22-preset-compact');
  await dolly(page, -10);
  await shot(page, '23-preset-compact-near');

  // --- F. Tall massing ------------------------------------------------------
  await resetCamera(page);
  await pickPreset(page, 1);
  await storeysSlider(page).click();
  await storeysSlider(page).press('End');
  await settle(page, 1300);
  await shot(page, '24-tall-tower');
  await dolly(page, -12);
  await shot(page, '25-tall-tower-near');
  await orbit(page, 130, 0);
  await shot(page, '26-tall-tower-az2');

  // --- G. Scheme comparison -------------------------------------------------
  await resetCamera(page);
  await storeysSlider(page).press('Home');
  await settle(page, 1200);
  const cards = page.locator('.scheme-choice');
  console.log('SCHEMES ' + JSON.stringify(await cards.allInnerTexts()));
  if (await cards.count() > 1) {
    await cards.nth(1).click();
    await page.waitForTimeout(1200);
    await shot(page, '27-scheme-2');
    await dolly(page, -10);
    await shot(page, '28-scheme-2-near');
    await cards.nth(0).click();
    await page.waitForTimeout(900);
  }

  // --- H. Street level: four headings, two depths ---------------------------
  await resetCamera(page);
  await setView(page, 'Street');
  await shot(page, '29-street-start');
  await shotMiniMap(page, '30-minimap-street-start');
  await turn(page, 6);
  await shot(page, '31-street-turn-90');
  await turn(page, 6);
  await shot(page, '32-street-turn-180');
  await turn(page, 6);
  await shot(page, '33-street-turn-270');
  await turn(page, 6);
  await walk(page, 3, true);
  await shot(page, '34-street-stride');
  await shotMiniMap(page, '35-minimap-street-stride');
  await turn(page, 6);
  await shot(page, '36-street-stride-turn');
  await walk(page, 4, true);
  await shot(page, '37-street-deeper');
  await walk(page, 6, true);
  await shot(page, '38-street-far');

  // --- I. Plan --------------------------------------------------------------
  await setView(page, 'Plan');
  await shot(page, '39-plan-default');
  await page.getByRole('button', { name: 'Zoom in on plan' }).click();
  await page.getByRole('button', { name: 'Zoom in on plan' }).click();
  await shot(page, '40-plan-zoom-in');
  await page.getByRole('button', { name: 'Zoom in on plan' }).click();
  await page.getByRole('button', { name: 'Zoom in on plan' }).click();
  await shot(page, '41-plan-zoom-max');
  for (let i = 0; i < 5; i += 1) await page.getByRole('button', { name: 'Zoom out on plan' }).click();
  await shot(page, '42-plan-zoom-out');
  for (let i = 0; i < 5; i += 1) await page.getByRole('button', { name: 'Zoom out on plan' }).click();
  await shot(page, '43-plan-zoom-min');

  // --- J. Detail crops of the study area at the default aerial --------------
  await setView(page, '3D');
  await resetCamera(page);
  await shot(page, '44-final-default');
  await dolly(page, -14);
  const box = await page.locator('.canvas-container').boundingBox();
  if (box) {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const crop = { x: Math.max(0, cx - 300), y: Math.max(0, cy - 210), width: 600, height: 420 };
    await shot(page, '45-crop-study-centre', crop);
    const right = { x: Math.max(0, cx + 100), y: Math.max(0, cy - 260), width: 600, height: 420 };
    await shot(page, '46-crop-study-right', right);
    const left = { x: Math.max(0, cx - 620), y: Math.max(0, cy - 100), width: 600, height: 420 };
    await shot(page, '47-crop-study-left', left);
  }
  await page.locator('.mini-map').screenshot({ path: `${DIR}/48-minimap-3d.png` });
  copyFileSync(`${DIR}/48-minimap-3d.png`, `${MIRROR}/48-minimap-3d.png`);
  for (const name of ['49-legend', '50-panel-inputs', '51-panel-audit']) {
    const target = name === '49-legend' ? '.layer-controls' : name === '50-panel-inputs' ? '.inputs-pane' : '.audit-pane';
    await page.locator(target).screenshot({ path: `${DIR}/${name}.png` });
    copyFileSync(`${DIR}/${name}.png`, `${MIRROR}/${name}.png`);
  }
  await shot(page, '52-final-default');

  console.log('CONSOLE_ERRORS ' + JSON.stringify(consoleErrors));
});

/**
 * Follow-up probes: same camera, layer toggles, and repeat frames so a scene
 * artifact can be told apart from a static modelling choice.
 */
test('render probes', async ({ page }) => {
  await page.goto('/');
  await settle(page, 1800);

  // Same camera, envelope on then off, then on again: any thin line that
  // changes with the envelope belongs to the envelope.
  await resetCamera(page);
  await dolly(page, -12);
  await shot(page, '60-probe-env-on');
  await page.getByRole('checkbox', { name: 'Height envelope' }).uncheck();
  await page.waitForTimeout(700);
  await shot(page, '61-probe-env-off');
  await page.getByRole('checkbox', { name: 'Height envelope' }).check();
  await page.waitForTimeout(700);

  await page.getByRole('checkbox', { name: 'Existing context' }).uncheck();
  await page.waitForTimeout(700);
  await shot(page, '62-probe-ctx-off');
  await page.getByRole('checkbox', { name: 'Existing context' }).check();
  await page.waitForTimeout(700);

  // Two frames of the identical camera. A stable line stays; flicker moves.
  await shot(page, '63-probe-stable-a');
  await page.waitForTimeout(1200);
  await shot(page, '64-probe-stable-b');

  // Ground outlines: study boundary preset, 3 floors, steep top-down.
  await pickPreset(page, 1);
  await resetCamera(page);
  await storeysSlider(page).click();
  await storeysSlider(page).press('ArrowUp');
  await storeysSlider(page).press('ArrowUp');
  await settle(page, 1200);
  await orbit(page, 0, 130);
  await dolly(page, -14);
  await shot(page, '65-probe-planish');

  // The tan solids at grazing angle: look at their base meeting the ground.
  await pickPreset(page, 1);
  await resetCamera(page);
  await orbit(page, 0, -60);
  await dolly(page, -6);
  await shot(page, '66-probe-tan-base');
  await orbit(page, 120, 0);
  await shot(page, '67-probe-tan-base-2');

  // Zoom out until the ground plane ends.
  await resetCamera(page);
  await dolly(page, 40);
  await orbit(page, 0, -60);
  await shot(page, '68-probe-world-edge');
  await dolly(page, 20);
  await shot(page, '69-probe-world-edge-2');
});

/** Which buildings inside the boundary are outline-only, and which are solid? */
test('render boundary probe', async ({ page }) => {
  await page.goto('/');
  await settle(page, 1800);
  await pickPreset(page, 2);
  await setView(page, 'Plan');
  await shot(page, '70-courtyard-plan');
  await setView(page, '3D');
  await resetCamera(page);
  await dolly(page, -20);
  await shot(page, '71-courtyard-topdown');
  await pickPreset(page, 1);
  await resetCamera(page);
  await dolly(page, -20);
  await shot(page, '72-study-topdown');
  await setView(page, 'Plan');
  await shot(page, '73-study-plan');
});

/** True top-down, envelope off, so ground outlines of replaced buildings are visible. */
test('render topdown probe', async ({ page }) => {
  await page.goto('/');
  await settle(page, 1800);
  await page.getByRole('checkbox', { name: 'Height envelope' }).uncheck();
  await page.waitForTimeout(600);
  await orbit(page, 0, 200);
  await resetCamera(page);
  await orbit(page, 0, 200);
  await dolly(page, -18);
  await shot(page, '74-topdown-envelope-off');
  await orbit(page, 60, 0);
  await shot(page, '75-topdown-az2');
  await page.getByRole('checkbox', { name: 'Existing context' }).uncheck();
  await page.waitForTimeout(700);
  await shot(page, '76-topdown-context-off');
});

/** Repeat a frame at 2x device pixels to separate scene artifacts from downsampling. */
test.describe('hi-dpi', () => {
  test.use({ deviceScaleFactor: 2, viewport: { width: 1366, height: 850 } });
  test('render hidpi probe', async ({ page }) => {
    await page.goto('/');
    await settle(page, 1800);
    await resetCamera(page);
    await shot(page, '77-hidpi-aerial');
    await dolly(page, -10);
    await shot(page, '78-hidpi-near');
    const box = await page.locator('.canvas-container').boundingBox();
    if (box) {
      await shot(page, '79-hidpi-crop', { x: 820, y: 260, width: 360, height: 260 });
    }
  });
});
