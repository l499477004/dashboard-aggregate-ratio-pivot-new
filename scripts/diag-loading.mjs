import { chromium } from 'playwright';

const browser = await chromium.launch();
const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1180, height: 700 } });
const page = await ctx.newPage();
const errors = [];
const failed = [];
page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
page.on('requestfailed', r => failed.push(`${r.url()} ${r.failure()?.errorText}`));

for (const url of ['https://localhost:5173/?mock=view', 'https://localhost:5173/?mock=config']) {
  console.log('=== ' + url + ' ===');
  errors.length = 0; failed.length = 0;
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(4000);
  const state = await page.evaluate(() => ({
    placeholder: document.querySelector('.placeholder')?.textContent?.trim() || null,
    tableRows: document.querySelectorAll('.pt tbody tr').length,
    panel: Boolean(document.querySelector('.panel')),
    devbar: Boolean(document.querySelector('.devbar')),
    bodyLen: document.body.innerText.length,
    htmlLang: document.documentElement.lang,
  }));
  console.log('DOM:', JSON.stringify(state));
  console.log('console errors:', errors.length ? errors.slice(0, 6).join(' | ') : '无');
  console.log('failed requests:', failed.length ? failed.slice(0, 6).join(' | ') : '无');
}
await browser.close();
