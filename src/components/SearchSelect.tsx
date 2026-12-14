import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { FieldType } from '@lark-base-open/js-sdk';

export interface SelectOption {
  value: string;
  label: string;
  /** 有 fieldType 就画类型图标 */
  fieldType?: FieldType;
}

interface Props {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  /** 传了就多一个空值选项，比如「跟随占比基准」「全部数据」 */
  emptyLabel?: string;
  disabled?: boolean;
}

/**
 * 字段类型图标。飞书规范要求「字段选择菜单通过 icon 标记字段类型」，
 * 这里按字段大类归并成 9 个图标，不引第三方图标库 —— 少一份依赖，也避开版权。
 */
const ICONS: Record<string, string> = {
  text: 'M3 4h10M8 4v9',
  number: 'M6 3 5 13M11 3 10 13M3.5 6h9M3 10h9',
  date: 'M2.5 4.5h11v9h-11zM2.5 7h11M5.5 2.5v3M10.5 2.5v3',
  select: 'M6 4.5h7M6 8h7M6 11.5h7M2.5 4.5h.01M2.5 8h.01M2.5 11.5h.01',
  user: 'M8 8.5a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8ZM3.2 13.5c0-2.4 2.1-3.8 4.8-3.8s4.8 1.4 4.8 3.8',
  link: 'M6.6 9.4 9.4 6.6M7.2 5.2 8.7 3.7a2.4 2.4 0 0 1 3.4 3.4L10.6 8.6M8.8 10.8 7.3 12.3a2.4 2.4 0 0 1-3.4-3.4L5.4 7.4',
  formula: 'M3.2 13.5c1.3 0 1.8-.9 2-2.2l1-6.1c.2-1.3.9-2.2 2-2.2M4.2 7.5h4M10 7.2l3 5M13 7.2l-3 5',
  attach: 'M11.2 5.6 6.4 10.4a1.9 1.9 0 1 0 2.7 2.7l5-5a3.1 3.1 0 0 0-4.4-4.4L4.4 9',
  checkbox: 'M2.8 3.5h10.4v10.4H2.8zM5.2 8.4l2 2 3.6-4.2',
  other: 'M8 6.4a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2Z',
};

function iconKey(type?: FieldType): string {
  switch (type) {
    case FieldType.Text:
    case FieldType.Url:
    case FieldType.Email:
    case FieldType.Phone:
    case FieldType.Barcode:
      return 'text';
    case FieldType.Number:
    case FieldType.Currency:
    case FieldType.Progress:
    case FieldType.Rating:
    case FieldType.AutoNumber:
      return 'number';
    case FieldType.DateTime:
    case FieldType.CreatedTime:
    case FieldType.ModifiedTime:
      return 'date';
    case FieldType.SingleSelect:
    case FieldType.MultiSelect:
      return 'select';
    case FieldType.User:
    case FieldType.CreatedUser:
    case FieldType.ModifiedUser:
    case FieldType.GroupChat:
      return 'user';
    case FieldType.SingleLink:
    case FieldType.DuplexLink:
    case FieldType.Lookup:
      return 'link';
    case FieldType.Formula:
      return 'formula';
    case FieldType.Attachment:
      return 'attach';
    case FieldType.Checkbox:
      return 'checkbox';
    default:
      return 'other';
  }
}

export function FieldTypeIcon({ type }: { type?: FieldType }) {
  return (
    <svg className="ss-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d={ICONS[iconKey(type)]} />
    </svg>
  );
}

/**
 * 浮层用 portal 挂到了 body 上，已经不在 .theme-light / .theme-dark 的
 * 作用域里，主题变量会全部取不到值（表现为背景透明、边框消失）。
 * 打开时把当前主题的类名和强调色一起搬过去。
 */
function themeOf(trigger: HTMLElement): { className: string; accent: string; accentWeak: string } {
  const app = trigger.closest('.app');
  const theme = Array.from(app?.classList ?? []).find(name => name.startsWith('theme-'));
  const styles = getComputedStyle(trigger);
  return {
    className: theme ?? 'theme-light',
    accent: styles.getPropertyValue('--accent').trim(),
    accentWeak: styles.getPropertyValue('--accent-weak').trim(),
  };
}

/** 浮层定位：按钮在可视区下半截就往上翻，避免被窗口底边切掉 */
function place(trigger: HTMLElement, menuHeight: number) {
  const box = trigger.getBoundingClientRect();
  const below = window.innerHeight - box.bottom;
  const flip = below < menuHeight && box.top > menuHeight;
  return {
    left: Math.min(box.left, window.innerWidth - box.width - 8),
    top: flip ? box.top - menuHeight - 4 : box.bottom + 4,
    width: box.width,
  };
}

/**
 * 带搜索的字段选择器。飞书发布规范要求字段选择必须能搜索、并用 icon 标类型，
 * 原生 select 两样都做不到，所以自己实现一个。
 *
 * 浮层用 portal 挂到 body + fixed 定位：配置面板本身是 overflow:auto，
 * 直接绝对定位会被裁掉，靠底部的下拉根本点不到。
 */
export function SearchSelect({ value, options, onChange, placeholder, emptyLabel, disabled }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null);
  const [skin, setSkin] = useState({ className: 'theme-light', accent: '', accentWeak: '' });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const current = options.find(option => option.value === value);
  const label = current?.label ?? (value ? value : emptyLabel ?? placeholder ?? '');

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return options;
    return options.filter(option => option.label.toLowerCase().includes(keyword));
  }, [options, query]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery('');
  }, []);

  const openMenu = () => {
    if (disabled) return;
    const trigger = triggerRef.current;
    if (!trigger) return;
    setQuery('');
    setPos(place(trigger, 260));
    setSkin(themeOf(trigger));
    setOpen(true);
  };

  /* 面板滚动、窗口缩放时浮层会跟按钮脱位，跟着重算一次 */
  useEffect(() => {
    if (!open) return;
    const sync = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      setPos(place(trigger, 260));
    };
    window.addEventListener('scroll', sync, true);
    window.addEventListener('resize', sync);
    return () => {
      window.removeEventListener('scroll', sync, true);
      window.removeEventListener('resize', sync);
    };
  }, [open]);

  /* 点外面关掉；Esc 也关 */
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);

  const pick = (next: string) => {
    onChange(next);
    close();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`control ss-trigger ${open ? 'is-open' : ''}`}
        onClick={() => (open ? close() : openMenu())}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        {current?.fieldType !== undefined && <FieldTypeIcon type={current.fieldType} />}
        <span className={`ss-value ${current ? '' : 'is-placeholder'}`}>{label || '\u00a0'}</span>
        <span className="ss-caret" aria-hidden="true">
          ▾
        </span>
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            className={`ss-menu ${skin.className}`}
            ref={menuRef}
            role="listbox"
            style={
              {
                left: pos.left,
                top: pos.top,
                width: pos.width,
                '--accent': skin.accent || undefined,
                '--accent-weak': skin.accentWeak || undefined,
              } as CSSProperties
            }
          >
            <input
              className="ss-search"
              autoFocus
              value={query}
              placeholder={t('panel.searchField')}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && filtered[0]) pick(filtered[0].value);
              }}
            />

            <div className="ss-list">
              {emptyLabel !== undefined && !query.trim() && (
                <button
                  type="button"
                  className={`ss-option ${value ? '' : 'is-on'}`}
                  onClick={() => pick('')}
                >
                  <span className="ss-option-label">{emptyLabel}</span>
                </button>
              )}

              {filtered.map(option => (
                <button
                  key={option.value}
                  type="button"
                  className={`ss-option ${option.value === value ? 'is-on' : ''}`}
                  onClick={() => pick(option.value)}
                  title={option.label}
                >
                  {option.fieldType !== undefined && <FieldTypeIcon type={option.fieldType} />}
                  <span className="ss-option-label">{option.label}</span>
                </button>
              ))}

              {!filtered.length && <p className="ss-none">{t('panel.noMatch')}</p>}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
