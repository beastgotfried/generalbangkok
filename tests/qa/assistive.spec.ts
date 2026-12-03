import { test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const SHOTS = '/tmp/qa-assistive-artifacts/shots';
const DIR = '/tmp/qa-assistive-artifacts';
mkdirSync(DIR, { recursive: true });
mkdirSync(SHOTS, { recursive: true });
const save = (name: string, data: unknown) => {
  writeFileSync(`${DIR}/${name}.json`, JSON.stringify(data, null, 2));
};

const settle = async (page: Page) => {
  await page.locator('.map-status').filter({ hasText: /Model updated|Study needs attention/ }).first().waitFor({ timeout: 40_000 });
  await page.waitForTimeout(350);
};

const open = async (page: Page) => {
  await page.goto('/');
  await settle(page);
};

/** Read the focused element: identity, name, ARIA, geometry and focus indicator. */
const focusInfo = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return { tag: 'BODY', name: '(document body)' } as any;
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const implicit = (e: Element): string => {
      const t = e.tagName.toLowerCase();
      if (t === 'a') return (e as HTMLAnchorElement).hasAttribute('href') ? 'link' : 'generic';
      if (t === 'button') return 'button';
      if (t === 'select') return 'combobox';
      if (t === 'input') {
        const ty = (e as HTMLInputElement).type;
        return ty === 'range' ? 'slider' : ty === 'checkbox' ? 'checkbox' : ty === 'number' ? 'spinbutton' : 'textbox';
      }
      if (t === 'summary') return 'summary (disclosure)';
      if (t === 'svg') return 'img';
      if (/^h[1-6]$/.test(t)) return 'heading';
      return 'generic';
    };
    const aria: Record<string, string> = {};
    for (const a of Array.from(el.attributes)) if (a.name.startsWith('aria-')) aria[a.name] = a.value;
    const label = el.getAttribute('aria-label');
    const labelledBy = el.getAttribute('aria-labelledby');
    let byId = '';
    if (labelledBy) byId = (document.getElementById(labelledBy)?.textContent ?? '').trim();
    const labelWrap = (el.closest('label')?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const text = (el.innerText ?? '').replace(/\s+/g, ' ').trim();
    const formControl = ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName);
    const name = label || byId || (formControl ? labelWrap : '') || text.slice(0, 90) || (formControl ? '' : (el as HTMLInputElement).value) || '(no accessible name)';
    // nearest ancestor that clips
    let clip = '';
    let clippedBy = '';
    let node: HTMLElement | null = el.parentElement;
    const outlinePad = parseFloat(cs.outlineWidth || '0') + Math.abs(parseFloat(cs.outlineOffset || '0'));
    while (node) {
      const pcs = getComputedStyle(node);
      if (pcs.overflow !== 'visible') {
        if (!clip) clip = `${node.tagName.toLowerCase()}.${String(node.className).slice(0, 40)} overflow=${pcs.overflow}`;
        const nr = node.getBoundingClientRect();
        if (rect.left - outlinePad < nr.left - 0.5 || rect.top - outlinePad < nr.top - 0.5 || rect.right + outlinePad > nr.right + 0.5 || rect.bottom + outlinePad > nr.bottom + 0.5) {
          clippedBy = `${node.tagName.toLowerCase()}.${String(node.className).slice(0, 30)} overflow=${pcs.overflow} box=[${Math.round(nr.left)},${Math.round(nr.top)},${Math.round(nr.right)},${Math.round(nr.bottom)}]`;
        }
      }
      node = node.parentElement;
    }
    const hiddenAncestor = el.closest('[aria-hidden="true"]') ? true : false;
    return {
      tag: el.tagName,
      type: el.getAttribute('type'),
      role: el.getAttribute('role') || implicit(el),
      aria,
      name,
      tabindex: el.getAttribute('tabindex'),
      classes: String(el.className).slice(0, 80),
      value: (el as HTMLInputElement).value ?? null,
      rect: [Math.round(rect.x), Math.round(rect.y), Math.round(rect.width), Math.round(rect.height)],
      visible: rect.width > 0 && rect.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0,
      hiddenAncestor,
      focusIndicator: {
        outline: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`,
        outlineOffset: cs.outlineOffset,
        boxShadow: cs.boxShadow,
      },
      clipAncestor: clip,
      outlineClippedBy: clippedBy,
    };
  });

/** Tab until the focused element matches `selector`. Returns tab presses used. */
const tabTo = async (page: Page, selector: string, text?: string, max = 220) => {
  for (let i = 1; i <= max; i += 1) {
    await page.keyboard.press('Tab');
    const hit = await page.evaluate(([sel, want]) => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return false;
      // supports a Playwright-style ':has-text("…")' suffix
      const m = sel.match(/^(.*?):has-text\("(.*)"\)$/);
      const base = m ? m[1] : sel;
      const needle = m ? m[2] : want ?? '';
      if (!el.matches(base)) return false;
      if (needle && !(el.textContent ?? '').includes(needle)) return false;
      return true;
    }, [selector, text ?? ''] as [string, string]);
    if (hit) return i;
  }
  return -1;
};

const readSlider = (page: Page, name: string) =>
  page.evaluate((label) => {
    const el = document.querySelector(`input[type="range"][aria-label="${label}"]`) as HTMLInputElement | null;
    if (!el) return null;
    const field = el.closest('label');
    return { value: el.value, output: field?.querySelector('output')?.textContent?.replace(/\s+/g, ' ').trim() ?? null };
  }, name);

const ledger = (page: Page) =>
  page.evaluate(() => {
    const q = (s: string) => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const dl: Record<string, string> = {};
    for (const row of Array.from(document.querySelectorAll('.metrics-ledger dl > div'))) {
      const dt = row.querySelector('dt')?.textContent?.trim() ?? '';
      const dd = row.querySelector('dd')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      dl[dt] = dd;
    }
    return { gfa: q('.gfa-total strong'), terms: dl, heading: q('.assessment-heading h2'), verdict: q('.verdict-note strong') };
  });

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => console.log('PAGEERROR', error.message));
});

test('focus order', async ({ page }) => {
  await open(page);
  const stops: any[] = [];
  const seen: string[] = [];
  for (let i = 1; i <= 90; i += 1) {
    await page.keyboard.press('Tab');
    const info = await focusInfo(page);
    const key = `${info.tag}|${info.name}|${JSON.stringify(info.rect)}`;
    info.step = i;
    stops.push(info);
    if (info.tag === 'BODY') break;
    if (seen.includes(key) && stops.length > 2) break;
    seen.push(key);
  }
  save('focus-order', stops);
  console.log('FOCUS STOPS', stops.length);
  for (const s of stops) console.log(`${s.step}. ${s.tag}[${s.type ?? ''}] role=${s.role} name="${s.name}" visible=${s.visible} outline="${s.focusIndicator?.outline}"`);
  await page.screenshot({ path: `${SHOTS}/focus-order-end.png` });
});

test('controls: view switches', async ({ page }) => {
  await open(page);
  const out: any = {};
  const group = await page.evaluate(() => {
    const g = document.querySelector('[aria-label="Visualization mode"]');
    return g ? { tag: g.tagName, role: g.getAttribute('role'), label: g.getAttribute('aria-label'), buttons: Array.from(g.querySelectorAll('button')).map(b => ({ name: b.textContent.trim(), pressed: b.getAttribute('aria-pressed') })) } : null;
  });
  out.group = group;
  out.tabsTo3D = await tabTo(page, 'button[aria-pressed][class*="active"]');
  // reach each view button by tabbing from the top
  const pressView = async (label: string) => {
    await page.goto('/');
    await settle(page);
    const n = await tabTo(page, `[aria-label="Visualization mode"] button:has-text("${label}")`);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);
    const state = await page.evaluate(() => ({
      pressed: Array.from(document.querySelectorAll('[aria-label="Visualization mode"] button')).map(b => `${b.textContent.trim()}=${b.getAttribute('aria-pressed')}`),
      plan: !!document.querySelector('.plan-view'),
      scene: !!document.querySelector('.scene-surface'),
      hud: document.querySelector('.street-hud')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
      focused: (document.activeElement as HTMLElement)?.textContent?.trim() ?? null,
      focusedTag: document.activeElement?.tagName ?? null,
    }));
    return { tabs: n, state };
  };
  out.plan = await pressView('Plan');
  out.street = await pressView('Street');
  out.three = await pressView('3D');
  save('controls-view-switches', out);
  console.log(JSON.stringify(out, null, 2));
});

test('controls: program (building type, three sliders)', async ({ page }) => {
  await open(page);
  const out: any = { before: await ledger(page) };
  out.typeGroup = await page.evaluate(() => {
    const g = document.querySelector('[aria-label="Building type"]');
    return g ? { role: g.getAttribute('role'), buttons: Array.from(g.querySelectorAll('button')).map(b => ({ name: b.textContent.trim(), pressed: b.getAttribute('aria-pressed') })) } : null;
  });
  out.tabsToOffice = await tabTo(page, '[aria-label="Building type"] button:has-text("Office")');
  out.officeFocused = await focusInfo(page);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  await settle(page);
  out.afterOffice = await page.evaluate(() => ({
    pressed: Array.from(document.querySelectorAll('[aria-label="Building type"] button')).map(b => `${b.textContent.trim()}=${b.getAttribute('aria-pressed')}`),
    focusStayed: (document.activeElement as HTMLElement)?.textContent?.trim() ?? null,
  }));
  out.ledgerAfterOffice = await ledger(page);

  out.sliders = await page.evaluate(() => Array.from(document.querySelectorAll('input[type="range"]')).map(el => ({ name: el.getAttribute('aria-label'), min: (el as HTMLInputElement).min, max: (el as HTMLInputElement).max, step: (el as HTMLInputElement).step, value: (el as HTMLInputElement).value, text: el.closest('label')?.querySelector('.field-label')?.textContent?.replace(/\s+/g, ' ').trim() })));

  const trySlider = async (label: string, key: string, times = 1) => {
    const before = await readSlider(page, label);
    const tabs = await tabTo(page, `input[type="range"][aria-label="${label}"]`);
    const focus = await focusInfo(page);
    const live: string[] = [];
    for (let i = 0; i < times; i += 1) await page.keyboard.press(key);
    const t0 = Date.now();
    while (Date.now() - t0 < 2500) {
      live.push(await page.locator('.map-status').textContent());
      await page.waitForTimeout(60);
    }
    await settle(page);
    const after = await readSlider(page, label);
    return { label, key, times, tabs, focus, before, after, changed: before?.value !== after?.value, statusTexts: [...new Set(live.map(t => (t ?? '').replace(/\s+/g, ' ').trim()))], ledger: await ledger(page) };
  };
  out.targetStoreys = await trySlider('Target storeys', 'ArrowRight', 3);
  out.floorToFloor = await trySlider('Floor-to-floor', 'ArrowLeft', 2);
  out.targetCoverage = await trySlider('Target coverage', 'ArrowRight', 2);
  out.boundarySetback = await trySlider('Boundary setback', 'ArrowRight', 2);
  out.roadReserve = await trySlider('Road reserve width', 'ArrowRight', 2);
  save('controls-program', out);
  console.log(JSON.stringify(out, null, 2).slice(0, 12000));
});

test('controls: road and preset selectors', async ({ page }) => {
  await open(page);
  const out: any = {};
  out.roads = await page.evaluate(() => {
    const s = document.querySelector('select[aria-label="Facing road segment"]') as HTMLSelectElement | null;
    return s ? { value: s.value, optionCount: s.options.length, selectedIndex: s.selectedIndex, selectedText: s.options[s.selectedIndex]?.text, options: Array.from(s.options).slice(0, 6).map(o => o.text) } : null;
  });
  out.tabsToRoad = await tabTo(page, 'select[aria-label="Facing road segment"]');
  out.roadFocus = await focusInfo(page);
  const roadState = () => page.evaluate(() => {
    const s = document.querySelector('select[aria-label="Facing road segment"]') as HTMLSelectElement;
    return { value: s.value, selectedIndex: s.selectedIndex, firstOptionText: s.options[0].text, status: document.querySelector('.map-status')?.textContent?.replace(/\s+/g, ' ').trim() ?? null, error: document.querySelector('.map-error')?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 200) ?? null, roadChoices: Array.from(s.options).slice(0, 4).map(o => o.text) };
  });
  const keys: any[] = [];
  for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(250);
    keys.push({ key, ...(await roadState()) });
  }
  out.arrowAttempts = keys;
  await page.keyboard.press('KeyS');
  await page.waitForTimeout(1000);
  out.afterTypeahead = await roadState();
  await settle(page).catch(() => {});
  out.afterSettle = { status: await page.locator('.map-status').textContent().catch(() => null), error: await page.locator('.map-error').textContent().catch(() => null), ledger: await ledger(page) };

  // preset select
  await page.goto('/');
  await settle(page);
  out.presets = await page.evaluate(() => {
    const s = document.querySelector('select[aria-label="Example geometry"]') as HTMLSelectElement | null;
    return s ? { value: s.value, optionCount: s.options.length, selectedIndex: s.selectedIndex, selectedText: s.options[s.selectedIndex]?.text, options: Array.from(s.options).map(o => `${o.text}${o.disabled ? ' (disabled)' : ''}`) } : null;
  });
  out.tabsToPreset = await tabTo(page, 'select[aria-label="Example geometry"]');
  out.presetFocus = await focusInfo(page);
  const presetState = () => page.evaluate(() => {
    const s = document.querySelector('select[aria-label="Example geometry"]') as HTMLSelectElement;
    return { value: s.value, selectedIndex: s.selectedIndex, selectedText: s.options[s.selectedIndex]?.text, area: document.querySelector('.plot-metrics strong')?.textContent ?? null, status: document.querySelector('.map-status')?.textContent?.replace(/\s+/g, ' ').trim() ?? null };
  });
  const pkeys: any[] = [];
  for (const key of ['ArrowDown', 'End', 'Home']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(300);
    pkeys.push({ key, ...(await presetState()) });
  }
  out.presetArrowAttempts = pkeys;
  await page.keyboard.press('KeyC');
  await page.waitForTimeout(1200);
  out.presetAfterTypeahead = await presetState();
  await settle(page).catch(() => {});
  out.presetLedger = await ledger(page);
  out.plotMetrics = await page.evaluate(() => Array.from(document.querySelectorAll('.plot-metrics div')).map(d => d.textContent.replace(/\s+/g, ' ').trim()));
  save('controls-selectors', out);
  console.log(JSON.stringify(out, null, 2));
});

test('controls: export, audit tabs, layer checkboxes, reset', async ({ page }) => {
  await open(page);
  const out: any = {};
  out.tabsToExport = await tabTo(page, 'button.export-button');
  out.exportFocus = await focusInfo(page);
  out.exportDisabled = await page.locator('button.export-button').isDisabled();
  try {
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.keyboard.press('Enter')]);
    out.download = { suggested: download.suggestedFilename() };
    await download.cancel();
  } catch (error) {
    out.download = { failed: String(error).slice(0, 200) };
  }

  await page.goto('/');
  await settle(page);
  out.tabs = await page.evaluate(() => ({
    role: document.querySelector('.audit-tabs')?.getAttribute('role'),
    label: document.querySelector('.audit-tabs')?.getAttribute('aria-label'),
    buttons: Array.from(document.querySelectorAll('.audit-tabs button')).map(b => ({ name: b.textContent.trim(), pressed: b.getAttribute('aria-pressed') })),
  }));
  out.tabsToSources = await tabTo(page, '.audit-tabs button:has-text("Sources")');
  out.sourcesFocus = await focusInfo(page);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  out.sourcesAfter = await page.evaluate(() => ({
    pressed: Array.from(document.querySelectorAll('.audit-tabs button')).map(b => `${b.textContent.trim()}=${b.getAttribute('aria-pressed')}`),
    headings: Array.from(document.querySelectorAll('.audit-pane h2, .audit-pane h3')).map(h => `${h.tagName} ${h.textContent.trim()}`).slice(0, 8),
    focusAfter: (document.activeElement as HTMLElement)?.textContent?.trim() ?? null,
    sourceCount: document.querySelectorAll('.audit-pane .source-record').length,
  }));
  out.tabsToAssessment = await tabTo(page, '.audit-tabs button:has-text("Assessment")');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  out.assessmentAfter = await page.evaluate(() => Array.from(document.querySelectorAll('.audit-tabs button')).map(b => `${b.textContent.trim()}=${b.getAttribute('aria-pressed')}`));

  await page.goto('/');
  await settle(page);
  out.layers = await page.evaluate(() => Array.from(document.querySelectorAll('.layer-controls input[type="checkbox"]')).map(i => ({ label: i.closest('label')?.textContent?.trim(), checked: (i as HTMLInputElement).checked, name: i.getAttribute('aria-label') })));
  out.tabsToEnvelope = await tabTo(page, '.layer-controls input[type="checkbox"]');
  out.envelopeFocus = await focusInfo(page);
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  out.envelopeAfter = await page.evaluate(() => Array.from(document.querySelectorAll('.layer-controls input[type="checkbox"]')).map(i => ({ label: i.closest('label')?.textContent?.trim(), checked: (i as HTMLInputElement).checked })));
  await page.keyboard.press('Tab');
  out.contextFocus = await focusInfo(page);
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  out.contextAfter = await page.evaluate(() => Array.from(document.querySelectorAll('.layer-controls input[type="checkbox"]')).map(i => ({ label: i.closest('label')?.textContent?.trim(), checked: (i as HTMLInputElement).checked })));

  await page.goto('/');
  await settle(page);
  out.valueBeforeReset = await readSlider(page, 'Target storeys');
  await tabTo(page, 'input[type="range"][aria-label="Target storeys"]');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await settle(page);
  out.valueChanged = await readSlider(page, 'Target storeys');
  out.tabsToReset = await tabTo(page, 'button.reset-study');
  out.resetFocus = await focusInfo(page);
  await page.keyboard.press('Enter');
  await settle(page);
  out.valueAfterReset = await readSlider(page, 'Target storeys');
  save('controls-actions', out);
  console.log(JSON.stringify(out, null, 2));
});

test('assessment text without canvas', async ({ page }) => {
  await open(page);
  const out: any = {};
  out.ledger = await ledger(page);
  out.asideText = await page.evaluate(() => (document.querySelector('.audit-pane') as HTMLElement).innerText.replace(/\n{2,}/g, '\n').trim());
  out.findings = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.findings details')).map((d) => {
      const s = d.querySelector('summary') as HTMLElement;
      return {
        status: String(d.className).replace('finding', '').trim(),
        summaryText: s.innerText.replace(/\s+/g, ' ').trim(),
        expanded: d.hasAttribute('open'),
        detailLength: (d.querySelector('.finding-detail')?.textContent ?? '').length,
        links: Array.from(d.querySelectorAll('.finding-detail a')).map(a => ({ text: a.textContent.trim(), href: (a as HTMLAnchorElement).href })),
      };
    }),
  );
  out.findingCount = out.findings.length;
  // keyboard: expand one finding with Enter
  const n = await tabTo(page, '.findings details summary');
  out.tabsToFirstFinding = n;
  out.findingFocus = await focusInfo(page);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  out.firstFindingExpanded = await page.evaluate(() => {
    const d = document.querySelector('.findings details');
    return { open: d?.hasAttribute('open'), detail: (d?.querySelector('.finding-detail') as HTMLElement)?.innerText?.replace(/\s+/g, ' ').trim().slice(0, 400) };
  });
  out.tabsToFloorLedger = await tabTo(page, 'details.floor-ledger summary');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  out.floorLedger = await page.evaluate(() => {
    const d = document.querySelector('details.floor-ledger');
    return { open: d?.hasAttribute('open'), text: (d as HTMLElement)?.innerText?.replace(/\s+/g, ' ').trim().slice(0, 500) };
  });
  await page.screenshot({ path: `${SHOTS}/assessment-aside.png` });
  save('assessment-text', out);
  console.log(JSON.stringify({ ledger: out.ledger, findingCount: out.findingCount, firstFindingExpanded: out.firstFindingExpanded?.open, floorLedgerOpen: out.floorLedger?.open }, null, 2));
});

test('canvas accessibility and street text', async ({ page }) => {
  await open(page);
  const out: any = {};
  out.canvases = await page.evaluate(() => Array.from(document.querySelectorAll('canvas')).map(c => ({ ariaHidden: c.getAttribute('aria-hidden'), role: c.getAttribute('role'), tabindex: c.getAttribute('tabindex'), rect: (() => { const r = c.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })() })));
  out.sceneState = await page.evaluate(() => document.querySelector('.scene-surface')?.getAttribute('data-scene-state') ?? null);
  out.srOnly = await page.evaluate(() => {
    const p = document.querySelector('.scene-surface .sr-only') as HTMLElement | null;
    if (!p) return null;
    const cs = getComputedStyle(p);
    return { text: p.textContent?.replace(/\s+/g, ' ').trim(), ariaHidden: p.getAttribute('aria-hidden'), position: cs.position, width: cs.width, height: cs.height, clip: cs.clip, display: cs.display, visibility: cs.visibility };
  });
  out.mapPane = await page.evaluate(() => {
    const s = document.querySelector('section.map-pane');
    return { role: s?.getAttribute('role'), label: s?.getAttribute('aria-label'), labelledby: s?.getAttribute('aria-labelledby') };
  });
  out.miniMapLabel = await page.evaluate(() => document.querySelector('.mini-map svg')?.getAttribute('aria-label'));
  // street mode
  await tabTo(page, '[aria-label="Visualization mode"] button:has-text("Street")');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  const streetState = async () => page.evaluate(() => ({
    hud: document.querySelector('.street-hud')?.innerText?.replace(/\s+/g, ' ').trim() ?? null,
    srOnly: document.querySelector('.scene-surface .sr-only')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
    walker: document.querySelector('.mini-map-walker')?.getAttribute('transform') ?? null,
    canvasAriaHidden: Array.from(document.querySelectorAll('canvas')).map(c => c.getAttribute('aria-hidden')),
    focused: { tag: document.activeElement?.tagName, name: (document.activeElement as HTMLElement)?.textContent?.trim()?.slice(0, 40) },
  }));
  out.streetInitial = await streetState();
  out.tabsToHud = await tabTo(page, '.street-hud');
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(800);
  out.streetAfterArrow = await streetState();
  await page.keyboard.press('Shift+ArrowUp');
  await page.waitForTimeout(800);
  out.streetAfterStride = await streetState();
  await page.screenshot({ path: `${SHOTS}/street-mode.png` });
  save('canvas-a11y', out);
  console.log(JSON.stringify(out, null, 2));
});

test('live region behaviour on recalculation', async ({ page }) => {
  await open(page);
  const out: any = {};
  out.liveRegions = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[aria-live], [role="status"], [role="alert"], [role="log"]')).map((e) => ({
      tag: e.tagName, cls: String(e.className).slice(0, 50), live: e.getAttribute('aria-live'), role: e.getAttribute('role'), atomic: e.getAttribute('aria-atomic'), text: (e as HTMLElement).innerText.replace(/\s+/g, ' ').trim().slice(0, 80),
    })),
  );
  out.ledgerInsideLive = await page.evaluate(() => !!document.querySelector('.metrics-ledger')?.closest('[aria-live], [role="status"], [role="alert"]'));
  out.findingsInsideLive = await page.evaluate(() => !!document.querySelector('.findings')?.closest('[aria-live], [role="status"], [role="alert"]'));
  out.gfaInsideLive = await page.evaluate(() => !!document.querySelector('.gfa-total')?.closest('[aria-live], [role="status"], [role="alert"]'));
  out.before = { ledger: await ledger(page), findings: await page.evaluate(() => Array.from(document.querySelectorAll('.findings details summary')).map(s => s.textContent.replace(/\s+/g, ' ').trim())) };

  const samples: string[] = [];
  await tabTo(page, 'input[type="range"][aria-label="Target coverage"]');
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowRight');
  const t0 = Date.now();
  while (Date.now() - t0 < 3500) {
    samples.push((await page.locator('.map-status').textContent()) ?? '');
    await page.waitForTimeout(40);
  }
  await settle(page);
  out.statusSequence = [...new Set(samples.map((s) => s.replace(/\s+/g, ' ').trim()))];
  out.after = { ledger: await ledger(page), findings: await page.evaluate(() => Array.from(document.querySelectorAll('.findings details summary')).map(s => s.textContent.replace(/\s+/g, ' ').trim())) };
  const beforeFindings = out.before.findings as string[];
  const afterFindings = out.after.findings as string[];
  out.findingsChanged = afterFindings.filter((f, i) => f !== beforeFindings[i]);
  out.findingCountBefore = beforeFindings.length;
  out.findingCountAfter = afterFindings.length;
  out.verdictAfter = out.after.ledger.verdict;
  out.announcementText = out.statusSequence.join(' / ');
  save('live-regions', out);
  console.log(JSON.stringify({ liveRegions: out.liveRegions, statusSequence: out.statusSequence, gfa: [out.before.ledger.gfa, out.after.ledger.gfa], terms: [out.before.ledger.terms, out.after.ledger.terms], findingsChanged: out.findingsChanged, verdictAfter: out.verdictAfter, counts: [out.findingCountBefore, out.findingCountAfter] }, null, 2));
});

test('drawing with keyboard only', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  const out: any = {};
  const toolbar = () => page.evaluate(() => ({
    text: document.querySelector('.drawing-toolbar')?.innerText?.replace(/\s+/g, ' ').trim() ?? null,
    role: document.querySelector('.drawing-toolbar')?.getAttribute('role') ?? null,
    buttons: Array.from(document.querySelectorAll('.drawing-toolbar button')).map(b => ({ name: b.getAttribute('aria-label') || b.textContent?.trim(), disabled: (b as HTMLButtonElement).disabled })),
  }));
  out.tabsToDraw = await tabTo(page, 'button:has-text("Draw a new boundary")');
  out.drawFocus = await focusInfo(page);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  out.afterActivate = await page.evaluate(() => ({
    drawing: !!document.querySelector('.plan-view.is-drawing'),
    pressed: Array.from(document.querySelectorAll('[aria-label="Visualization mode"] button')).map(b => `${b.textContent.trim()}=${b.getAttribute('aria-pressed')}`),
    toolbarText: document.querySelector('.drawing-toolbar')?.innerText?.replace(/\s+/g, ' ').trim() ?? null,
    svgName: document.querySelector('.plan-view svg')?.getAttribute('aria-label'),
    svgRole: document.querySelector('.plan-view svg')?.getAttribute('role'),
    svgTabindex: document.querySelector('.plan-view svg')?.getAttribute('tabindex'),
    drawingHandles: Array.from(document.querySelectorAll('.plot-handle')).map(g => ({ tag: g.tagName, tabindex: g.getAttribute('tabindex'), role: g.getAttribute('role') })),
    focused: { tag: document.activeElement?.tagName, name: (document.activeElement as HTMLElement)?.getAttribute('aria-label') || (document.activeElement as HTMLElement)?.textContent?.trim()?.slice(0, 40) },
    caption: document.querySelector('.map-caption')?.innerText?.replace(/\s+/g, ' ').trim(),
  }));
  out.toolbarOnEntry = await toolbar();
  // Escape while focus is still on the button that started the tool
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  out.escapeFromButton = await page.evaluate(() => ({ drawing: !!document.querySelector('.plan-view.is-drawing'), toolbar: document.querySelector('.drawing-toolbar')?.innerText?.replace(/\s+/g, ' ').trim() ?? null, focused: document.activeElement?.tagName }));
  out.tabsToSvg = await tabTo(page, '.plan-view svg');
  out.svgFocus = await focusInfo(page);
  const attempts: any[] = [];
  for (const key of ['Enter', 'Space', 'ArrowRight', 'ArrowUp', 'KeyA', 'Shift+ArrowRight', 'Backspace', 'Enter']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(220);
    attempts.push({ key, ...(await toolbar()) });
  }
  out.addPointAttempts = attempts;
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  out.afterEscape = await page.evaluate(() => ({
    drawing: !!document.querySelector('.plan-view.is-drawing'),
    toolbar: document.querySelector('.drawing-toolbar')?.innerText ?? null,
    focused: { tag: document.activeElement?.tagName, name: (document.activeElement as HTMLElement)?.getAttribute('aria-label') || (document.activeElement as HTMLElement)?.textContent?.trim()?.slice(0, 40) },
    svgName: document.querySelector('.plan-view svg')?.getAttribute('aria-label'),
  }));
  await page.screenshot({ path: `${SHOTS}/plan-view.png` }).catch(() => {});

  // closing the drawing toolbar from inside it
  await page.goto('/');
  await settle(page);
  await tabTo(page, 'button:has-text("Draw a new boundary")');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  out.tabsToCancel = await tabTo(page, 'button[aria-label="Cancel drawing"]');
  out.cancelFocus = await focusInfo(page);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  out.focusAfterCancel = await page.evaluate(() => ({
    tag: document.activeElement?.tagName,
    isBody: document.activeElement === document.body,
    name: (document.activeElement as HTMLElement)?.getAttribute('aria-label') || (document.activeElement as HTMLElement)?.textContent?.trim()?.slice(0, 40),
    drawing: !!document.querySelector('.plan-view.is-drawing'),
  }));

  // the keyboard path that does exist: numeric vertex editor
  await page.goto('/');
  await settle(page);
  out.areaBefore = await page.evaluate(() => document.querySelector('.plot-metrics strong')?.textContent ?? null);
  out.tabsToVertexEditor = await tabTo(page, 'details.vertex-editor summary');
  out.vertexSummaryFocus = await focusInfo(page);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  out.vertexRows = await page.evaluate(() => Array.from(document.querySelectorAll('.vertex-row input')).map(i => ({ label: i.getAttribute('aria-label'), value: (i as HTMLInputElement).value })));
  out.tabsToFirstVertexInput = await tabTo(page, '.vertex-row input');
  out.vertexFocus = await focusInfo(page);
  const before = await page.evaluate(() => (document.activeElement as HTMLInputElement).value);
  const target = (Number(before) + 0.00005).toFixed(6);
  await page.keyboard.press('Meta+A');
  await page.keyboard.type(target);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(2500);
  out.vertexEdit = {
    before,
    typed: target,
    after: await page.evaluate(() => Array.from(document.querySelectorAll('.vertex-row input')).map(i => (i as HTMLInputElement).value)),
    areaAfter: await page.evaluate(() => document.querySelector('.plot-metrics strong')?.textContent ?? null),
    status: await page.locator('.map-status').textContent().catch(() => null),
    focusAfter: await page.evaluate(() => ({ tag: document.activeElement?.tagName, name: (document.activeElement as HTMLElement)?.getAttribute('aria-label') })),
  };
  save('drawing-keyboard', out);
  console.log(JSON.stringify(out, null, 2));
});

test('street mode arrow keys versus sliders and focus', async ({ page }) => {
  await open(page);
  const out: any = {};
  const state = () => page.evaluate(() => ({
    walker: document.querySelector('.mini-map-walker')?.getAttribute('transform') ?? null,
    hud: document.querySelector('.street-hud')?.innerText?.replace(/\s+/g, ' ').trim() ?? null,
    srOnly: document.querySelector('.scene-surface .sr-only')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
    minimapLabel: document.querySelector('.mini-map svg')?.getAttribute('aria-label') ?? null,
    active: { tag: document.activeElement?.tagName, type: (document.activeElement as HTMLInputElement)?.type, name: (document.activeElement as HTMLElement)?.getAttribute('aria-label') || (document.activeElement as HTMLElement)?.textContent?.trim()?.slice(0, 40) },
  }));
  // enter street mode; focus stays on the Street button
  await tabTo(page, '[aria-label="Visualization mode"] button:has-text("Street")');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  out.onEntry = await state();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(700);
  out.afterTurnRight = await state();
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(700);
  out.afterWalkForward = await state();
  await page.keyboard.press('Shift+ArrowUp');
  await page.waitForTimeout(700);
  out.afterStride = await state();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(800);
  out.afterMoreWalking = await state();
  // walk a long way: does the reported street name ever change, and is it announced?
  for (let i = 0; i < 30; i += 1) await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(900);
  out.afterLongWalk = await state();
  out.srOnlyAnnouncement = await page.evaluate(() => {
    const p = document.querySelector('.scene-surface .sr-only') as HTMLElement | null;
    return p ? { ariaLive: p.getAttribute('aria-live'), role: p.getAttribute('role'), insideLive: !!p.closest('[aria-live]'), insideStatus: !!p.closest('[role="status"], [role="alert"]'), hudAriaLive: document.querySelector('.street-hud')?.getAttribute('aria-live'), hudRole: document.querySelector('.street-hud')?.getAttribute('role') } : null;
  });
  // reset to the start heading for the slider test
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(600);

  // sliders keep their arrow keys
  out.tabsToStoreys = await tabTo(page, 'input[type="range"][aria-label="Target storeys"]');
  out.sliderBefore = await readSlider(page, 'Target storeys');
  out.beforeSliderArrow = await state();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(600);
  out.sliderAfter = await readSlider(page, 'Target storeys');
  out.afterSliderArrow = await state();

  // a button in the page: arrows are taken by the walker
  out.tabsToSchemeButton = await tabTo(page, 'button.scheme-choice');
  out.focusAtButton = await state();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(700);
  out.afterButtonArrow = await state();
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(700);
  out.afterButtonArrowUp = await state();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  out.afterEscape = await page.evaluate(() => ({
    pressed: Array.from(document.querySelectorAll('[aria-label="Visualization mode"] button')).map(b => `${b.textContent.trim()}=${b.getAttribute('aria-pressed')}`),
    hud: document.querySelector('.street-hud')?.innerText ?? null,
    dialogOpen: !!document.querySelector('[role="dialog"]'),
  }));
  const n = await tabTo(page, '[aria-label="Visualization mode"] button:has-text("Plan")');
  out.tabsToPlanFromStreet = n;
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  out.afterLeave = await page.evaluate(() => ({
    pressed: Array.from(document.querySelectorAll('[aria-label="Visualization mode"] button')).map(b => `${b.textContent.trim()}=${b.getAttribute('aria-pressed')}`),
    plan: !!document.querySelector('.plan-view'),
    hud: document.querySelector('.street-hud')?.innerText ?? null,
    walkerMarker: !!document.querySelector('.mini-map-walker'),
    focused: document.activeElement?.textContent?.trim(),
  }));
  save('street-arrows', out);
  console.log(JSON.stringify(out, null, 2));
});

test('headings, landmarks and accessible names', async ({ page }) => {
  await open(page);
  const out: any = {};
  out.headings = await page.evaluate(() => Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6')).map(h => ({ level: Number(h.tagName[1]), text: h.textContent.replace(/\s+/g, ' ').trim().slice(0, 70) })));
  out.landmarks = await page.evaluate(() => Array.from(document.querySelectorAll('header, main, nav, aside, section, footer, [role]')).map(e => ({ tag: e.tagName.toLowerCase(), role: e.getAttribute('role'), label: e.getAttribute('aria-label'), labelledby: e.getAttribute('aria-labelledby'), cls: String(e.className).slice(0, 30) })).filter(e => ['header', 'main', 'nav', 'aside', 'section', 'footer'].includes(e.tag) || e.role));
  out.controlsWithoutName = await page.evaluate(() => {
    const nameOf = (el: Element) => {
      const al = el.getAttribute('aria-label');
      if (al) return al.trim();
      const lb = el.getAttribute('aria-labelledby');
      if (lb) return (document.getElementById(lb)?.textContent ?? '').trim();
      if (el.tagName === 'INPUT' || el.tagName === 'SELECT') {
        const lab = el.closest('label');
        if (lab) return lab.textContent.replace(/\s+/g, ' ').trim();
      }
      return (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    };
    return Array.from(document.querySelectorAll('a[href], button, input, select, summary, [tabindex]:not([tabindex="-1"])')).map(el => ({ tag: el.tagName, type: el.getAttribute('type'), name: nameOf(el), nameLength: nameOf(el).length, cls: String(el.className).slice(0, 40), disabled: (el as HTMLButtonElement).disabled ?? undefined })).filter(x => x.nameLength === 0);
  });
  out.controlCount = await page.evaluate(() => Array.from(document.querySelectorAll('a[href], button, input, select, summary, [tabindex]:not([tabindex="-1"])')).length);
  out.duplicateNames = await page.evaluate(() => {
    const counts: Record<string, number> = {};
    for (const el of Array.from(document.querySelectorAll('button'))) {
      const n = (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
      counts[n] = (counts[n] ?? 0) + 1;
    }
    return Object.entries(counts).filter(([, c]) => c > 1);
  });
  out.documentTitle = await page.title();
  out.lang = await page.evaluate(() => document.documentElement.lang);
  save('semantics', out);
  console.log(JSON.stringify(out, null, 2));
});

test('contrast of smallest text', async ({ page }) => {
  await open(page);
  const out = await page.evaluate(() => {
    const parse = (c: string) => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    };
    const lum = (c: { r: number; g: number; b: number }) => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    };
    const ratio = (a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) => {
      const l1 = lum(a), l2 = lum(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const bgOf = (el: Element) => {
      let node: Element | null = el;
      let gradient = false;
      while (node) {
        const cs = getComputedStyle(node);
        if (cs.backgroundImage && cs.backgroundImage !== 'none') gradient = true;
        const bg = parse(cs.backgroundColor);
        if (bg && bg.a > 0.95) return { bg, gradient, node: node.tagName };
        node = node.parentElement;
      }
      return { bg: parse(getComputedStyle(document.body).backgroundColor) ?? { r: 16, g: 24, b: 26, a: 1 }, gradient, node: 'body' };
    };
    const rows: any[] = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent ?? '').join(' ').replace(/\s+/g, ' ').trim();
      if (!own) continue;
      const size = parseFloat(cs.fontSize);
      if (size > 12) continue;
      const fg = parse(cs.color);
      if (!fg) continue;
      const { bg, gradient } = bgOf(el);
      const flat = fg.a < 1 ? { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a) } : fg;
      rows.push({
        text: own.slice(0, 55),
        cls: String(el.className).slice(0, 45),
        tag: el.tagName,
        size,
        weight: cs.fontWeight,
        color: cs.color,
        bg: `rgb(${bg.r}, ${bg.g}, ${bg.b})`,
        gradientBehind: gradient,
        ratio: Number(ratio(flat, bg).toFixed(2)),
        segment: el.closest('.inputs-pane') ? 'inputs' : el.closest('.audit-pane') ? 'audit' : el.closest('.map-pane') ? 'map' : 'header',
      });
    }
    rows.sort((a, b) => a.ratio - b.ratio);
    const distinct: any[] = [];
    for (const row of rows) if (!distinct.some((d) => d.cls === row.cls && d.size === row.size && d.ratio === row.ratio)) distinct.push(row);
    return { total: rows.length, belowAA: rows.filter((r) => r.ratio < 4.5).length, belowAAA: rows.filter((r) => r.ratio < 7).length, belowAArows: rows.filter((r) => r.ratio < 4.5), worst: distinct.slice(0, 24), nineAndUnder: distinct.filter((r) => r.size <= 10).slice(0, 20) };
  });
  const three = out;
  await tabTo(page, '[aria-label="Visualization mode"] button:has-text("Street")');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  const street = await page.evaluate(() => {
    const els = [document.querySelector('.street-hud strong'), document.querySelector('.street-hud span'), document.querySelector('.map-caption span'), document.querySelector('.layer-controls small'), document.querySelector('.map-status')];
    const parse = (c: string) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const lum = (c: { r: number; g: number; b: number }) => { const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    return els.filter(Boolean).map((el) => {
      const cs = getComputedStyle(el as Element);
      let node: Element | null = el as Element; let bg = { r: 0, g: 0, b: 0, a: 1 }; let bgNode = '';
      while (node) { const c = parse(getComputedStyle(node).backgroundColor); if (c && c.a > 0.95) { bg = c; bgNode = node.tagName + '.' + String((node as HTMLElement).className).slice(0, 30); break; } node = node.parentElement; }
      const fg = parse(cs.color) ?? { r: 255, g: 255, b: 255, a: 1 };
      const l1 = lum(fg), l2 = lum(bg);
      return { text: (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim().slice(0, 50), size: parseFloat(cs.fontSize), color: cs.color, bg: `rgb(${bg.r}, ${bg.g}, ${bg.b})`, bgNode, ratio: Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2)) };
    });
  });
  save('contrast', { three, street });
  console.log(JSON.stringify({ three: { total: three.total, belowAA: three.belowAA, belowAAA: three.belowAAA, belowAArows: three.belowAArows }, street }, null, 2));
});

test('focus order inside plan view', async ({ page }) => {
  await open(page);
  await tabTo(page, '[aria-label="Visualization mode"] button:has-text("Plan")');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  const stops: any[] = [];
  for (let i = 1; i <= 20; i += 1) {
    await page.keyboard.press('Tab');
    const info = await focusInfo(page);
    info.step = i;
    stops.push(info);
    if (info.tag === 'BODY') break;
  }
  save('focus-order-plan', stops);
  for (const s of stops) console.log(`${s.step}. ${s.tag}[${s.type ?? ''}] role=${s.role} name="${String(s.name).slice(0, 60)}" outline=${s.focusIndicator?.outline} clipped=${s.outlineClippedBy || '-'}`);
  await page.screenshot({ path: `${SHOTS}/focus-plan-view.png` });
});

test('focus ring clipping on edge-aligned controls', async ({ page }) => {
  await open(page);
  const measure = () => page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    if (!el || el === document.body) return { tag: 'BODY' };
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const pad = parseFloat(cs.outlineWidth) + Math.abs(parseFloat(cs.outlineOffset));
    const box = { left: r.left - pad, top: r.top - pad, right: r.right + pad, bottom: r.bottom + pad };
    let node: HTMLElement | null = el.parentElement;
    let clip: DOMRect | null = null;
    let clipName = '';
    while (node) {
      const pcs = getComputedStyle(node);
      if (pcs.overflow !== 'visible') { clip = node.getBoundingClientRect(); clipName = `${node.tagName}.${String(node.className).slice(0, 30)} overflow=${pcs.overflow}`; break; }
      node = node.parentElement;
    }
    const cut = clip ? {
      left: Math.max(0, Math.round(clip.left - box.left)),
      top: Math.max(0, Math.round(clip.top - box.top)),
      right: Math.max(0, Math.round(box.right - clip.right)),
      bottom: Math.max(0, Math.round(box.bottom - clip.bottom)),
    } : null;
    return { tag: el.tagName, name: el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 40), outlineWidth: cs.outlineWidth, outlineOffset: cs.outlineOffset, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], clipName, clippedPx: cut, ringWidthPx: pad };
  });
  const out: any = {};
  await tabTo(page, '[aria-label="Visualization mode"] button:has-text("Plan")');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  out.planSvg = { tabs: await tabTo(page, '.plan-view svg') };
  out.planSvg.info = await measure();
  await page.screenshot({ path: `${SHOTS}/focus-plan-svg.png` });
  await tabTo(page, '.audit-tabs button');
  out.auditTab = await measure();
  await tabTo(page, '.inputs-pane input[type="range"]');
  out.slider = await measure();
  save('focus-clipping', out);
  console.log(JSON.stringify(out, null, 2));
});

test('focus after error recovery', async ({ page }) => {
  await open(page);
  const out: any = {};
  await tabTo(page, 'select[aria-label="Facing road segment"]');
  await page.keyboard.press('KeyS');
  await page.waitForTimeout(1200);
  out.errorState = await page.evaluate(() => ({
    alertText: ((document.querySelector('.map-error') as HTMLElement)?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 160),
    alertRole: document.querySelector('.map-error')?.getAttribute('role'),
    status: document.querySelector('.map-status')?.textContent?.trim(),
    ledgerPresent: !!document.querySelector('.metrics-ledger'),
    findings: document.querySelectorAll('.findings details').length,
  }));
  const n = await tabTo(page, '.map-error button');
  out.tabsToRecover = n;
  out.recoverFocus = await focusInfo(page);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  out.afterRecover = await page.evaluate(() => ({
    activeTag: document.activeElement?.tagName,
    isBody: document.activeElement === document.body,
    activeName: (document.activeElement as HTMLElement)?.getAttribute('aria-label') || (document.activeElement as HTMLElement)?.textContent?.trim()?.slice(0, 40),
    view: Array.from(document.querySelectorAll('[aria-label="Visualization mode"] button')).map(b => `${b.textContent.trim()}=${b.getAttribute('aria-pressed')}`),
    alertStillThere: !!document.querySelector('.map-error'),
    planPresent: !!document.querySelector('.plan-view'),
  }));
  save('error-recovery', out);
  console.log(JSON.stringify(out, null, 2));
});

test('screenshots for evidence', async ({ page }) => {
  await open(page);
  await tabTo(page, 'input[type="range"][aria-label="Target storeys"]');
  await page.screenshot({ path: `${SHOTS}/01-focus-slider.png` });
  await page.evaluate(() => (document.querySelector('.audit-pane') as HTMLElement).scrollTo(0, 250));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/02-assessment.png` });
  await tabTo(page, '[aria-label="Visualization mode"] button:has-text("Street")');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${SHOTS}/03-street.png` });
  await tabTo(page, '[aria-label="Visualization mode"] button:has-text("Plan")');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  await tabTo(page, '.plan-view svg');
  await page.screenshot({ path: `${SHOTS}/05-plan-svg-focus.png` });
  await tabTo(page, 'button:has-text("Draw a new boundary")');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${SHOTS}/04-draw-mode.png` });
  await tabTo(page, '.audit-tabs button');
  await page.screenshot({ path: `${SHOTS}/06-audit-tab-focus.png` });
  console.log('shots done');
});
