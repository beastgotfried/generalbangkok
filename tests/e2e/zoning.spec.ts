import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

/**
 * The zoning figures come from the committed plan fixture. The browser must
 * never call the BMA plan service, BaanScope, or any external host: a demo on
 * a plane behaves identically to one in Bangkok. This test records every
 * request the page makes and fails on the first external one.
 */
test('published plan zone is read from the fixture with no live service call', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => requests.push(request.url()));
  await page.goto('/');
  await expect(page.locator('.map-status')).toContainText('Model updated');

  // The rule card under the sliders shows the published numbers, not the
  // hand-written Y.9 transcript.
  const ruleZone = await page.locator('.rule-identity span').first().textContent();
  expect(ruleZone).toContain('พ.5');
  const farPair = await page.locator('.rule-pair span').first().textContent();
  expect(farPair).toContain('10');
  const osrPair = await page.locator('.rule-pair span').nth(1).textContent();
  expect(osrPair).toContain('3');

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  const download = await downloadPromise;
  const report = JSON.parse(await readFile((await download.path())!, 'utf8'));

  expect(report.scenario.rules.farMax).toBe(10);
  expect(report.scenario.rules.osrMinPercent).toBe(3);
  // The scenario evidence flag stays an input; the plan read is reported
  // through the assessment findings.
  expect(report.scenario.zoneEvidence).toBe('unknown');
  const resolution = report.assessment.findings.find(
    (finding: { id: string }) => finding.id === 'zone-plan-resolution',
  );
  expect(resolution?.status).toBe('pass');
  expect(resolution?.explanation).toContain('พ.5-6');
  expect(resolution?.explanation).toContain('FAR not more than 10:1');
  const far = report.assessment.schemes[0].findings.find(
    (finding: { id: string }) => finding.id === 'far',
  );
  expect(far?.limit).toBe(10);
  expect(far?.sourceIds).toContain('bma-plan-2556-zone-service');

  // The single most important constraint: not one request left the local dev
  // server. Assets, the notice file, everything comes from 127.0.0.1.
  const external = requests.filter(
    url => !url.startsWith('http://127.0.0.1') && !url.startsWith('http://localhost'),
  );
  expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
  const planService = requests.filter(url => /bangkok\.go\.th|baanscope|arcgis/i.test(url));
  expect(planService).toEqual([]);
});
