import { chromium } from 'playwright';

/** 直接验证 dist/ 构建产物：相对路径 + 三语 + 表格渲染 */
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1180, height: 700 },
  deviceScaleFactor: 2,
  ignoreHTTPSErrors: true,
  locale: 'ja-JP',
});
const page = await context.newPage();
const failed = [];
page.on('pageerror', error => failed.push(error.message));
page.on('requestfailed', request => failed.push(`${request.url()} ${request.failure()?.errorText}`));

await page.goto('https://localhost:4174/?mock=config', { waitUntil: 'load' });
await page.waitForSelector('.pt tbody tr', { timeout: 20000 });
await page.waitForTimeout(900);
await page.addStyleTag({ content: '.devbar{display:none!important}' });

const info = await page.evaluate(() => {
  const rows = document.querySelectorAll('.pt tbody tr').length;
  const panelWidth = Math.round(document.querySelector('.panel').getBoundingClientRect().width);
  const lang = document.documentElement.lang;
  const title = document.querySelector('.rt-title')?.textContent?.trim();
  const save = document.querySelector('.save-btn')?.textContent?.trim();
  return { rows, panelWidth, lang, title, save };
});
console.log('生产构建：', JSON.stringify(info));
console.log('页面错误：', failed.length ? failed.join(' | ') : '无');

/* 配置面板里的搜索选择器也要能用 */
await page.locator('.panel .ss-trigger').nth(1).click();
await page.fill('.ss-search', '类目');
await page.waitForTimeout(200);
console.log('浮层搜索后选项数：', await page.evaluate(() => document.querySelectorAll('.ss-option').length));

await page.screenshot({ path: '.shots/ui/node16-dist.png' });
await browser.close();
