import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { bitable } from '@lark-base-open/js-sdk';

import zh from './locales/zh.json';
import en from './locales/en.json';
import jp from './locales/jp.json';

/** 飞书市场要求支持中、日、英三种语言 */
export type Lang = 'zh' | 'en' | 'jp';

const SUPPORTED: Lang[] = ['zh', 'en', 'jp'];

/**
 * 把宿主语言归一化。飞书给的是 zh / zh-CN / en / ja 这类值，
 * 我们只关心三档：中文（含港澳台）、日文、其余一律英文。
 */
export function normalizeLang(raw: string | undefined): Lang {
  const value = (raw || '').toLowerCase();
  if (value.startsWith('zh')) return 'zh';
  if (value.startsWith('ja')) return 'jp';
  return 'en';
}

/** 浏览器里预览时按 navigator.language 猜一个，猜不出就是英文 */
function guessLang(): Lang {
  const nav = typeof navigator === 'undefined' ? '' : navigator.language;
  return normalizeLang(nav);
}

/**
 * 从宿主拿语言。宿主不可用（本地预览、桥接异常）时退回浏览器语言，
 * 无论如何都要给一个结果，不能因为取语言失败就白屏。
 */
export async function detectLang(): Promise<Lang> {
  try {
    // 桥接没就绪时这个 Promise 可能一直不 resolve，超时就按浏览器语言处理
    const raw = await Promise.race([
      bitable.bridge.getLanguage(),
      new Promise<string>(resolve => window.setTimeout(() => resolve(''), 1200)),
    ]);
    if (raw) return normalizeLang(raw);
  } catch {
    // 不在宿主里，走浏览器语言
  }
  return guessLang();
}

export function initI18n(lang: Lang): void {
  /*
   * <html lang> 同时管两件事：无障碍朗读的语言，以及 CSS 里按语言切字体栈
   * （日文那套字体在 styles.css 里挂的是 html[lang='ja']）。
   */
  document.documentElement.lang = lang === 'jp' ? 'ja' : lang === 'zh' ? 'zh-CN' : 'en';

  i18n.use(initReactI18next).init({
    resources: {
      zh: { translation: zh },
      en: { translation: en },
      jp: { translation: jp },
    },
    lng: lang,
    fallbackLng: 'en',
    supportedLngs: SUPPORTED,
    interpolation: {
      // React 自己会转义，这里再转一次会把引号变成 &quot;
      escapeValue: false,
    },
  });
}

/** 非组件代码（lib/ 里的格式化函数）用这个取文案 */
export function t(key: string, options?: Record<string, unknown>): string {
  return (options ? i18n.t(key, options) : i18n.t(key)) as string;
}

export default i18n;
