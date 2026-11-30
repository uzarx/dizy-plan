const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
(async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1512, height: 982 } });
    const errors = [], uploads = [], failedAssets = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (r.method() !== 'GET') uploads.push(r.url()); });
    page.on('response', r => { if (r.status() >= 400) failedAssets.push(`${r.status()} ${r.url()}`); });
    const base = process.env.DIZY_URL || 'http://127.0.0.1:8780';
    await page.goto(base);
    await page.waitForFunction(() => project?.entities.length > 10 && !loading);
    await page.locator('#file-input').setInputFiles('examples/demo-plan.dxf');
    await page.waitForFunction(() => !loading && project.name === 'demo-plan.dxf', null, { timeout: 180000 });
    assert(await page.evaluate(() => project.entities.length > 10));
    console.log('PASS browser Python DXF import');
    if (fs.existsSync('tests/artifacts/demo.dwg')) {
      await page.locator('#file-input').setInputFiles('tests/artifacts/demo.dwg');
      await page.waitForFunction(() => !loading && project.name === 'demo.dwg', null, { timeout: 180000 });
      assert(await page.evaluate(() => project.entities.length > 10));
      const download = page.waitForEvent('download', { timeout: 180000 });
      await page.locator('#export-btn').click();
      await page.locator('[data-format=dxf]').click();
      await (await download).saveAs('tests/artifacts/dwg-roundtrip.dxf');
      console.log('PASS real DWG import and DXF re-export');
    }
    // Drawing names and notes must remain text, never HTML.
    await page.evaluate(() => { project.name = '<img src=x onerror=alert(1)>'; syncUI(); });
    assert.equal(await page.locator('#project-name img').count(), 0);
    await page.screenshot({ path: 'tests/artifacts/dizycad-web.png' });
    await page.goto(base + '/bim/');
    await page.locator('#ifc-file').setInputFiles('tests/fixtures/bim-m.ifc');
    await page.waitForFunction(() => Number(document.querySelector('#element-count').textContent) > 0, null, { timeout: 60000 });
    console.log('PASS IFC model in browser');
    assert.deepEqual(uploads, [], 'Drawings must never be uploaded');
    assert.deepEqual(failedAssets, []);
    assert.deepEqual(errors, []);
    console.log('PASS no uploads, missing assets or browser errors');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
