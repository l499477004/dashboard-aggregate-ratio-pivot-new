import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newContext({ viewport: { width: 1180, height: 700 }, deviceScaleFactor: 2, locale: 'zh-CN' })
  .then(c => c.newPage());
await page.goto('http://localhost:5174/?mock=config', { waitUntil: 'load' });
await page.waitForSelector('.pt tbody tr');
await page.waitForTimeout(800);
await page.addStyleTag({ content: '.devbar{display:none!important}' });

/* 打开「行维度」的字段选择器，看搜索和类型图标 */
const trigger = page.locator('.panel .ss-trigger').nth(1);
await trigger.click();
await page.waitForSelector('.ss-menu');
await page.waitForTimeout(250);
await page.screenshot({ path: '.shots/ui/select-open.png' });

const info = await page.evaluate(() => {
  const menu = document.querySelector('.ss-menu');
  const opts = Array.from(menu.querySelectorAll('.ss-option'));
  const r = menu.getBoundingClientRect();
  return {
    optionCount: opts.length,
    withIcon: opts.filter(o => o.querySelector('svg')).length,
    box: `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`,
    first: opts.slice(0, 3).map(o => o.innerText.trim()),
  };
});
console.log('菜单：', JSON.stringify(info));

/* 搜索过滤 */
await page.fill('.ss-search', '类目');
await page.waitForTimeout(200);
const after = await page.evaluate(() => document.querySelectorAll('.ss-option').length);
console.log('搜索「类目」后剩余选项：', after);
await page.screenshot({ path: '.shots/ui/select-search.png' });

await browser.close();
