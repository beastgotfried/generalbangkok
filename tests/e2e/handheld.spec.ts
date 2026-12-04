import { expect, test } from '@playwright/test';

/**
 * Handheld device & relative-sizing verification across common phone and
 * compact tablet viewports. Verifies zero horizontal overflow, zero HUD
 * overlay collisions, fluid relative scaling of the map pane, touch-safe
 * control heights, touch-action guards, iOS anti-zoom input font sizes,
 * sticky Draw/Place framing, and the dedicated Constraints fit-notes tab.
 */

const HANDHELD_VIEWPORTS = [
  [320, 568],
  [375, 667],
  [390, 844],
  [430, 932],
  [768, 1024],
] as const;

test('handheld viewports scale relatively with zero overflow, zero collisions, and touch-safe controls', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  const mapHeights: number[] = [];

  for (const [width, height] of HANDHELD_VIEWPORTS) {
    await page.setViewportSize({ width, height });

    for (const mode of ['3D', 'Plan', 'Street'] as const) {
      await page.getByRole('button', { name: mode, exact: true }).click();
      const check = await page.evaluate(() => {
        const overflowX = document.documentElement.scrollWidth - window.innerWidth;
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
            if (ix > 0.5 && iy > 0.5) overlaps.push(`${a.name} x ${b.name}`);
          }
        }
        return { overflowX, overlaps };
      });
      expect(check.overflowX, `horizontal overflow at ${width}x${height} ${mode}`).toBeLessThanOrEqual(0);
      expect(check.overlaps, `HUD collisions at ${width}x${height} ${mode}`).toEqual([]);
    }

    await page.getByRole('button', { name: '3D', exact: true }).click();
    const layout = await page.evaluate(() => {
      const map = document.querySelector<HTMLElement>('.map-pane')!.getBoundingClientRect();
      const scene = document.querySelector<HTMLElement>('.scene-surface');
      const select = document.querySelector<HTMLElement>('.select-field select');
      const controls = [
        '.export-button',
        '.view-toggle button',
        '.icon-button.floating',
        '.outline-button',
        '.type-options button',
        '.audit-tabs button',
      ];
      const minTargetHeight = Math.min(
        ...controls.flatMap(sel =>
          [...document.querySelectorAll<HTMLElement>(sel)]
            .map(el => el.getBoundingClientRect().height)
            .filter(h => h > 0),
        ),
      );
      return {
        mapHeight: Math.round(map.height),
        sceneTouchAction: scene ? getComputedStyle(scene).touchAction : '',
        selectFontSize: select ? Number.parseFloat(getComputedStyle(select).fontSize) : 0,
        minTargetHeight,
      };
    });
    mapHeights.push(layout.mapHeight);
    expect(layout.sceneTouchAction, `3D touch-action at ${width}x${height}`).toBe('none');

    if (width <= 679) {
      expect(layout.minTargetHeight, `touch targets >= 40px at ${width}x${height}`).toBeGreaterThanOrEqual(40);
      expect(layout.selectFontSize, `anti-zoom select font >= 16px at ${width}x${height}`).toBeGreaterThanOrEqual(16);
    }

    // Expanded MiniMap stays strictly inside the handheld viewport.
    await page.getByRole('button', { name: 'Enlarge the area map to pick a region' }).click();
    const modalRect = await page.locator('.mini-map.is-expanded').evaluate(el => el.getBoundingClientRect());
    expect(modalRect.bottom, `modal bottom at ${width}x${height}`).toBeLessThanOrEqual(height);
    expect(modalRect.right, `modal right at ${width}x${height}`).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
  }

  // Relative mapping: map height grows monotonically from small phone (320x568) to tall phone (430x932).
  expect(mapHeights[0]!).toBeLessThan(mapHeights[2]!);
  expect(mapHeights[2]!).toBeLessThan(mapHeights[3]!);
  expect(pageErrors).toEqual([]);
});

test('dedicated Constraints tab displays live region-fit pointers beside Assessment, Site, and Sources', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  // Four tabs exist side by side in the audit bar.
  for (const label of ['Assessment', 'Site', 'Constraints', 'Sources'] as const) {
    await expect(page.getByRole('button', { name: label, exact: true })).toBeVisible();
  }

  // Constraints tab opens the Region Fit pointers and physical constraints list.
  await page.getByRole('button', { name: 'Constraints', exact: true }).click();
  const fit = page.locator('.fit-summary');
  await expect(fit).toBeVisible();
  await expect(fit).toContainText('Points to note');
  expect(await fit.locator('.fit-point').count()).toBeGreaterThanOrEqual(4);
  await expect(fit).toContainText(/Strong transit fit|Longer transit walk/);
  await expect(fit).toContainText('MRT consent check');
  await expect(fit).toContainText('Pre-design enquiries');

  // Sticky map pane stays active in Place mode on handheld.
  await page.getByRole('button', { name: 'Place a plot here' }).click();
  const position = await page.locator('.map-pane').evaluate(el => getComputedStyle(el).position);
  expect(position).toBe('sticky');
  await page.keyboard.press('Escape');

  // Sources tab lists priority-ordered hyperlinks without descriptive prose blocks.
  await page.getByRole('button', { name: 'Sources', exact: true }).click();
  const headings = await page.locator('.source-section-title').allTextContents();
  expect(headings[0]).toContain('Governing rules');
  expect(headings[1]).toContain('Site & map context');
  expect(await page.locator('.source-record a').count()).toBeGreaterThanOrEqual(4);
  expect(await page.locator('.source-record p').count()).toBe(0);
});
