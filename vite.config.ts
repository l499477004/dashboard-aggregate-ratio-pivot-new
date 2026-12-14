import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 插件部署在独立域名根目录（https://chaoqian.rainy.cc.cd/），用绝对路径最稳：
// 飞书用带查询参数的地址加载插件时，相对路径容易解析错。
// 如果改放到子目录（如 /plugin/），把 base 改成 '/plugin/' 再重新构建。
const certUrl = new URL('./.local-https/localhost-cert.pem', import.meta.url);
const keyUrl = new URL('./.local-https/localhost-key.pem', import.meta.url);

// 飞书自定义插件只接受 https 地址，本地真机联调必须让 dev server 也走 https。
// 证书由 mkcert 生成，SAN 含 localhost / 127.0.0.1 / 192.168.1.200；
// 缺证书时退回 http，不影响普通本地预览。
// DEV_HTTPS=0 npm run dev 可强制走 http —— 反向代理自己终止 TLS 时需要（代理转发明文）。
const httpsEnabled = process.env.DEV_HTTPS !== '0';
const https =
  httpsEnabled && existsSync(certUrl) && existsSync(keyUrl)
    ? { cert: readFileSync(certUrl), key: readFileSync(keyUrl) }
    : undefined;

export default defineConfig({
  /*
   * 飞书发布要求：base 必须是 './'，绝对路径会导致部署失败。
   * 相对路径在「独立域名根目录」和「子路径」两种部署下都能正确解析，
   * 所以本地开发、自建域名、开发者中心三种场景可以共用一份配置。
   */
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    // SDK 本身体积就接近 1MB，调高阈值避免每次构建都告警
    chunkSizeWarningLimit: 1200,
    target: 'es2020',
  },
  server: {
    // host: true 才能用 192.168.1.200 访问（默认只听 localhost）
    host: true,
    port: 5173,
    strictPort: true,
    https,
    // 反向代理 / 隧道把 chaoqian.rainy.cc.cd 指到本机时，Host 头不是 localhost，
    // 必须在白名单里，否则 Vite 会以 403 拒掉（页面一片空白，只报 Blocked request）。
    // 前置点表示放行该域名的所有子域。
    allowedHosts: ['chaoqian.rainy.cc.cd', '.rainy.cc.cd', 'localhost', '127.0.0.1', '192.168.1.200'],
  },
  preview: {
    port: 4173,
    strictPort: true,
    // 预览也用同一张 mkcert 证书：vite 自签的那张 TLS 版本太老，
    // Chromium 120 会直接 ERR_SSL_VERSION_OR_CIPHER_MISMATCH，冒烟脚本起不来。
    https,
  },
});
