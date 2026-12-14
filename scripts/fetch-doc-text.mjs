import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const url = process.argv[2];
const out = process.argv[3] || '.shots/flow-doc.md';
const browser = await chromium.launch();
const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 1400, height: 900 } });
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(8000);
const result = await page.evaluate(() => {
  const data = window.DATA?.clientVars?.data;
  if (!data?.block_map) return { error: 'no block_map', keys: Object.keys(window.DATA || {}) };
  const bm = data.block_map;
  const seq = data.block_sequence || Object.keys(bm);
  const lines = [];
  const walk = (id, depth = 0) => {
    const block = bm[id];
    if (!block || depth > 8) return;
    const d = block.data || {};
    let text = d.text?.initialAttributedTexts?.text?.['0'] || '';
    const pool = d.text?.apool?.numToAttrib || {};
    for (const [k, attrib] of Object.entries(pool)) {
      if (attrib[0] === 'link') text = text.replace(new RegExp('\\*' + k, 'g'), ` [${decodeURIComponent(attrib[1])}] `);
    }
    if (text.trim()) lines.push('  '.repeat(depth) + text);
    for (const child of d.children || []) walk(typeof child === 'string' ? child : child.id, depth + 1);
  };
  const roots = Array.isArray(seq) ? seq : Object.keys(seq);
  roots.forEach(id => walk(typeof id === 'string' ? id : id.id));
  return { count: lines.length, lines };
});
if (result.error) console.log(JSON.stringify(result).slice(0, 3000));
else {
  writeFileSync(out, result.lines.join('\n'), 'utf8');
  console.log(`wrote ${result.count} lines to ${out}`);
}
await browser.close();
