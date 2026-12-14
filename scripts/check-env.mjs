#!/usr/bin/env node
/**
 * 飞书多维表格仪表盘插件 · 环境自检
 *
 * 用法：node scripts/check-env.mjs
 * 退出码：0 全部通过（或有警告）；1 存在失败项（发布前必须修掉）
 *
 * 只读检查，不改任何文件。Node 16.19.0 与 Node 22 下都能跑。
 */
import { execSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rows = [];

const ok = (name, detail) => rows.push({ name, level: 'ok', detail });
const warn = (name, detail) => rows.push({ name, level: 'warn', detail });
const fail = (name, detail) => rows.push({ name, level: 'fail', detail });
const manual = (name, detail) => rows.push({ name, level: 'manual', detail });

const read = (p) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), 'utf8') : null);
const run = (cmd) => {
  try {
    return execSync(cmd, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return null;
  }
};

// ---------- 1. 工具链 ----------
const nodeVer = process.versions.node;
const npmVer = run('npm -v') || '未知';
const isReleaseChain = nodeVer.startsWith('16.19.');

if (isReleaseChain) {
  ok('Node 版本', `${nodeVer}（符合发布要求 16.19.0）`);
} else {
  warn('Node 版本', `${nodeVer}（非发布工具链，提审前需切到 16.19.0）`);
}

if (isReleaseChain) {
  if (npmVer.startsWith('8.19.')) ok('npm 版本', npmVer);
  else warn('npm 版本', `${npmVer}（发布要求 8.19.3）`);
} else {
  ok('npm 版本', `${npmVer}（日常开发用，不做发布校验）`);
}

const nvmrc = (read('.nvmrc') || '').trim();
if (!nvmrc) warn('.nvmrc', '缺失，换机器时容易装错 Node 版本');
else if (isReleaseChain && !nvmrc.startsWith('16')) warn('.nvmrc', `${nvmrc} 与当前发布工具链不一致`);
else ok('.nvmrc', nvmrc);

const portable = '.node16/node-v16.19.0-win-x64/node.exe';
if (existsSync(join(ROOT, portable))) ok('便携版 Node 16', portable);
else warn('便携版 Node 16', '不存在；需要时重新解压到 .node16/，或改用 nvm');

// ---------- 2. 依赖 ----------
const pkg = JSON.parse(read('package.json') || '{}');

if (existsSync(join(ROOT, 'node_modules'))) {
  const missing = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter(
    (d) => !existsSync(join(ROOT, 'node_modules', d))
  );
  if (missing.length) fail('依赖安装', `缺少 ${missing.length} 个：${missing.slice(0, 5).join(', ')}`);
  else ok('依赖安装', `${Object.keys(pkg.dependencies || {}).length + Object.keys(pkg.devDependencies || {}).length} 个依赖齐全`);
} else {
  fail('依赖安装', 'node_modules 不存在，先跑 npm install');
}

if (existsSync(join(ROOT, 'package-lock.json'))) ok('lock 文件', 'package-lock.json 存在');
else warn('lock 文件', '缺失，两次安装可能装出不同版本');

// ---------- 3. 构建产物 ----------
const distIndex = read('dist/index.html');
if (!distIndex) {
  fail('dist 产物', 'dist/index.html 不存在，先跑 npm run build');
} else {
  ok('dist 产物', `index.html ${(distIndex.length / 1024).toFixed(1)}KB`);
  const refs = [...distIndex.matchAll(/(?:src|href)="\.\/([^"]+)"/g)].map((m) => m[1]);
  const broken = refs.filter((r) => !existsSync(join(ROOT, 'dist', r)));
  if (broken.length) fail('产物完整性', `引用了不存在的文件：${broken.join(', ')}`);
  else if (refs.length) ok('产物完整性', `${refs.length} 个资源引用全部存在`);
  else warn('产物完整性', 'index.html 里没找到 ./ 相对引用，检查 base 配置');

  // 外部资源（CDN / 外链字体）会被审核判为不自包含
  const external = [...distIndex.matchAll(/(?:src|href)="(https?:\/\/[^"]+)"/g)].map((m) => m[1]);
  if (external.length) fail('自包含', `引用了外部资源：${external.slice(0, 3).join(', ')}`);
  else ok('自包含', '无 CDN / 外链资源');

  if (distIndex.includes('crossorigin') && external.length) warn('自包含', '存在 crossorigin 外链，确认不是字体');
}

const viteConf = read('vite.config.ts') || '';
const baseMatch = viteConf.match(/base:\s*['"]([^'"]+)['"]/);
if (!baseMatch) warn('base 配置', 'vite.config.ts 里没读到 base');
else if (baseMatch[1] === './') ok('base 配置', "./（发布要求）");
else fail('base 配置', `${baseMatch[1]} —— 必须是 './'，绝对路径会部署失败`);

// ---------- 3.5 静态服务上架要求 ----------
if (pkg.output === 'dist') ok('output 配置', 'dist（飞书跳过打包，直接上传该目录）');
else if (pkg.output) warn('output 配置', `${pkg.output} —— 确认这就是要上传的目录`);
else warn('output 配置', '未设置 output，飞书会自己构建；建议加 "output": "dist"');

const trackedDist = run('git ls-files dist');
const dirtyDist = run('git status --porcelain dist');
if (!trackedDist) {
  fail('dist 入库', 'dist 未被 git 跟踪，静态服务发布需要提交产物');
} else if (dirtyDist) {
  fail('dist 入库', `dist 有 ${dirtyDist.split('\n').length} 处未提交改动，发版会上传旧产物`);
} else {
  ok('dist 入库', `${trackedDist.split('\n').length} 个文件已提交`);
}

const branchName = run('git rev-parse --abbrev-ref HEAD');
const enginesNode = (pkg.engines && pkg.engines.node) || '';
if (!enginesNode) warn('engines 声明', 'package.json 未声明 Node 版本');
else if (enginesNode !== '16.19.0') warn('engines 声明', `${enginesNode}，发布要求 16.19.0`);
else ok('engines 声明', '16.19.0 / npm 8.19.3');

// ---------- 4. 本地 HTTPS ----------
const certPath = join(ROOT, '.local-https/localhost-cert.pem');
const keyPath = join(ROOT, '.local-https/localhost-key.pem');
if (existsSync(certPath) && existsSync(keyPath)) {
  try {
    const cert = new X509Certificate(readFileSync(certPath));
    const daysLeft = Math.floor((new Date(cert.validTo) - Date.now()) / 86400000);
    if (daysLeft < 0) fail('本地证书', `已过期（${cert.validTo}）`);
    else if (daysLeft < 30) warn('本地证书', `${daysLeft} 天后过期（${cert.validTo}）`);
    else ok('本地证书', `有效，剩余 ${daysLeft} 天，SAN 含 ${cert.subjectAltName?.split(',').length || 0} 个域名`);
  } catch (e) {
    warn('本地证书', `解析失败：${e.message}`);
  }
} else {
  warn('本地证书', '.local-https/ 缺证书，真机联调会退回 http（飞书只接受 https）');
}

// ---------- 5. 仓库 ----------
const branch = run('git rev-parse --abbrev-ref HEAD');
if (!branch) warn('Git', '不是 git 仓库或 git 不可用');
else {
  const dirty = run('git status --porcelain');
  if (dirty) warn('Git', `当前分支 ${branch}，有 ${dirty.split('\n').length} 处未提交改动`);
  else ok('Git', `当前分支 ${branch}，工作区干净`);
}

// ---------- 6. 人工确认项（无法自动检测）----------
manual('开放平台应用', '应用是否已发布过版本？未发布时 OpenAPI 一律报 currently in creation status');
manual('仓库地址与分支', `开放平台配置的 git 分支必须是 Node 16 工具链那条（当前 ${branchName}，指向 main）`);
manual('权限 scope', 'bitable:app:readonly（读记录）+ bitable:app；必须选用户身份 user_access_token');
manual('可用范围', '全员 / 指定部门，发版后再改需重新发版');
manual('提审材料', '图标 240×240、名称、介绍、截图、技术文档、隐私声明');
manual('按需加载 / 性能', '首屏 1.18MB（gzip 377KB），几万行读表耗时未压测');

// ---------- 输出 ----------
const icon = { ok: '✓', warn: '!', fail: '×', manual: '·' };
const label = { ok: '通过', warn: '警告', fail: '失败', manual: '人工' };
const pad = (s, n) => s + ' '.repeat(Math.max(0, n - [...s].reduce((w, c) => w + (c.charCodeAt(0) > 255 ? 2 : 1), 0)));

console.log(`\n飞书仪表盘插件 · 环境自检  (${ROOT})\n`);
console.log(`${pad('项目', 20)}${pad('结果', 8)}说明`);
console.log('-'.repeat(96));
for (const r of rows) {
  console.log(`${icon[r.level]} ${pad(r.name, 19)}${pad(label[r.level], 8)}${r.detail}`);
}

const fails = rows.filter((r) => r.level === 'fail');
const warns = rows.filter((r) => r.level === 'warn');
console.log('-'.repeat(96));
console.log(`失败 ${fails.length} · 警告 ${warns.length} · 人工确认 ${rows.filter((r) => r.level === 'manual').length}`);
if (fails.length) console.log('\n发布前必须修掉失败项。');
else if (!isReleaseChain) console.log('\n提审前记得切到 Node 16.19.0 重新 install/build。');

process.exit(fails.length ? 1 : 0);
