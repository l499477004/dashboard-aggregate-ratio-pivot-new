import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { detectLang, initI18n } from './i18n';

const container = document.getElementById('root');

/**
 * i18n 必须在首屏之前就绪，否则第一帧会闪一下 key 或者英文，
 * 所以这里等语言检测完再挂载。检测本身有超时兜底，不会卡住渲染。
 */
async function boot() {
  initI18n(await detectLang());
  if (!container) return;
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

boot();
