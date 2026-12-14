import { chromium } from 'playwright';

/**
 * 三语冒烟：分别用 zh-CN / en-US / ja-JP 的浏览器语言打开本地预览，
 * 确认界面文案全部走 i18n、没有漏翻的中文字符串，也没有渲染出原始 key。
 */
const browser = await chromium.launch();
const cases = [
  { locale: 'zh-CN', shot: 'i18n-zh' },
  { locale: 'en-US', shot: 'i18n-en' },
  { locale: 'ja-JP', shot: 'i18n-jp' },
];

for (const item of cases) {
  const context = await browser.newContext({
    viewport: { width: 1180, height: 640 },
    deviceScaleFactor: 2,
    locale: item.locale,
  });
  const page = await context.newPage();
  await page.goto('http://localhost:5174/?mock=config', { waitUntil: 'load' });
  await page.waitForSelector('.pt tbody tr', { timeout: 20000 });
  await page.waitForTimeout(900);
  await page.addStyleTag({ content: '.devbar{display:none!important}' });

  const report = await page.evaluate(() => {
    const text = document.body.innerText;
    // 没翻译的 key 会以 xx.yy 形式露出来
    const keys = text.match(/\b(?:app|common|rollup|table|pivot|metric|filter|dev|band|config|panel)\.[A-Za-z]+\b/g);
    const cjk = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
    return { keys: keys ? Array.from(new Set(keys)) : [], cjk };
  });

  console.log(`${item.locale}: 中文汉字 ${report.cjk} 个，裸 key ${report.keys.length} 个`);
  if (report.keys.length) console.log('  漏翻：', report.keys.join(', '));

  await page.screenshot({ path: `.shots/ui/${item.shot}.png`, fullPage: false });
  await context.close();
}

await browser.close();
console.log('完成');
