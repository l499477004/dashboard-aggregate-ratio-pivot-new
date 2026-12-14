import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { distinctValues } from '../lib/local';
import type { FilterState, LocalField, LocalTable } from '../lib/types';

interface Props {
  table: LocalTable;
  state: FilterState;
  /** 要显示哪些筛选维度，顺序即展示顺序 */
  fields: LocalField[];
  /** 日期范围筛选用的字段，没有就不显示日期按钮 */
  dateField?: LocalField;
  /** 未筛选的记录数 */
  total: number;
  /** 筛选后的记录数 */
  filtered: number;
  loading: boolean;
  error: string;
  onChange: (next: FilterState) => void;
  onReload: () => void;
}

function shortDate(value: string): string {
  return value ? value.slice(5) : '';
}

/**
 * 组件自带的筛选栏。
 * 仪表盘的切片器不会传给插件，所以筛选做在组件里：看板的人自己筛，
 * 状态只存在当前会话，不写进配置，避免某个人的选择被固化。
 */
export function FilterBar({
  table,
  state,
  fields,
  dateField,
  total,
  filtered,
  loading,
  error,
  onChange,
  onReload,
}: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<string | null>(null);

  const dateFilter = state.dateFilter;

  const valuesOf = (fieldId: string) =>
    state.filters.find(filter => filter.fieldId === fieldId)?.values ?? [];

  const dateActive = Boolean(dateFilter && (dateFilter.start || dateFilter.end));
  const activeCount = state.filters.filter(filter => filter.values.length > 0).length + (dateActive ? 1 : 0);

  const toggleFilterValue = (fieldId: string, value: string) => {
    const current = valuesOf(fieldId);
    const next = current.includes(value) ? current.filter(item => item !== value) : [...current, value];
    const rest = state.filters.filter(filter => filter.fieldId !== fieldId);
    onChange({ ...state, filters: next.length ? [...rest, { fieldId, values: next }] : rest });
  };

  const patchDate = (patch: { start?: string; end?: string }) => {
    if (!dateField) return;
    const base = dateFilter ?? { fieldId: dateField.fieldId, start: '', end: '' };
    onChange({ ...state, dateFilter: { ...base, fieldId: dateField.fieldId, ...patch } });
  };

  const clearAll = () => onChange({ filters: [], dateFilter: null });

  const dateLabel = dateActive
    ? `${shortDate(dateFilter?.start ?? '') || '…'} ~ ${shortDate(dateFilter?.end ?? '') || '…'}`
    : t('filter.date');

  if (!fields.length && !dateField) return null;

  return (
    <section className="fb">
      <div className="fb-bar">
        {dateField && (
          <button
            type="button"
            className={`fb-btn ${open === '__date' ? 'is-open' : ''} ${dateActive ? 'is-on' : ''}`}
            onClick={() => setOpen(open === '__date' ? null : '__date')}
          >
            {dateLabel}
            {dateActive && <b className="fb-badge">1</b>}
          </button>
        )}

        {fields.map(field => {
          const count = valuesOf(field.fieldId).length;
          return (
            <button
              key={field.fieldId}
              type="button"
              className={`fb-btn ${open === field.fieldId ? 'is-open' : ''} ${count ? 'is-on' : ''}`}
              onClick={() => setOpen(open === field.fieldId ? null : field.fieldId)}
            >
              {field.fieldName}
              {count > 0 && <b className="fb-badge">{count}</b>}
            </button>
          );
        })}

        {activeCount > 0 && (
          <button type="button" className="fb-clear" onClick={clearAll}>
            {t('common.clear')}
          </button>
        )}

        <div className="fb-meta-group">
          <span className="fb-meta">
            {loading ? (
              t('common.loading')
            ) : error ? (
              <span className="fb-error">{t('common.loadFailed')}</span>
            ) : activeCount > 0 ? (
              <>{t('common.recordsFiltered', { from: total.toLocaleString(), to: filtered.toLocaleString() })}</>
            ) : (
              <>{t('common.records', { count: total.toLocaleString() })}</>
            )}
          </span>

          <button
            type="button"
            className="fb-reload"
            onClick={onReload}
            disabled={loading}
            title={t('common.reload')}
            aria-label={t('common.reload')}
          >
            ⟳
          </button>
        </div>
      </div>

      {open === '__date' && dateField && (
        <div className="fb-panel">
          <div className="fb-panel-head">
            <span>{dateField.fieldName}</span>
            {dateActive && (
              <button
                type="button"
                className="fb-panel-clear"
                onClick={() => onChange({ ...state, dateFilter: null })}
              >
                {t('common.clear')}
              </button>
            )}
          </div>
          <div className="fb-dates">
            <input
              type="date"
              className="fb-date"
              value={dateFilter?.start ?? ''}
              onChange={event => patchDate({ start: event.target.value })}
            />
            <span className="fb-dash">~</span>
            <input
              type="date"
              className="fb-date"
              value={dateFilter?.end ?? ''}
              onChange={event => patchDate({ end: event.target.value })}
            />
          </div>
        </div>
      )}

      {open && open !== '__date' && (
        <div className="fb-panel">
          <div className="fb-panel-head">
            <span>{fields.find(field => field.fieldId === open)?.fieldName}</span>
            <button
              type="button"
              className="fb-panel-clear"
              onClick={() => onChange({ ...state, filters: state.filters.filter(item => item.fieldId !== open) })}
            >
              {t('common.clear')}
            </button>
          </div>
          <div className="fb-chips">
            {distinctValues(table, open, 80).map(option => (
              <button
                key={option}
                type="button"
                className={`chip ${valuesOf(open).includes(option) ? 'chip-on' : ''}`}
                onClick={() => toggleFilterValue(open, option)}
              >
                {option}
              </button>
            ))}
          </div>
          <p className="fb-hint">{t('filter.hint')}</p>
        </div>
      )}

      {error && !loading && <p className="fb-error-line">{t('filter.error', { error })}</p>}
    </section>
  );
}
