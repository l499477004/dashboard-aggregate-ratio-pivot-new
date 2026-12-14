import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ICategory, IDataRange } from '@lark-base-open/js-sdk';
import { ACCENT_PRESETS, ROLLUP_LABEL, createRow, isGroupableField, isNumericField } from '../lib/config';
import { isFilterableType } from '../lib/local';
import { RATIO_BAND_COLORS } from '../lib/table';
import { t } from '../i18n';
import { SearchSelect } from './SearchSelect';
import type { PluginConfig, RollupKey, RowConfig, TableMeta } from '../lib/types';

interface Props {
  config: PluginConfig | null;
  tables: TableMeta[];
  categories: ICategory[];
  ranges: IDataRange[];
  saving: boolean;
  saved: boolean;
  onPatch: (patch: Partial<PluginConfig>) => void;
  onTableChange: (tableId: string) => void;
  onSave: () => void;
}

/**
 * 区间边界输入。要保留用户正在敲的文本（比如刚敲的逗号），
 * 否则 "0,5," 会被 parse 成 [0,5] 再把输入框覆盖回去，逗号永远敲不进去。
 * 只有值被外部改掉（换表、重置）时才同步文本。
 */
function BoundsInput({
  value,
  placeholder,
  onChange,
}: {
  value: number[];
  placeholder: string;
  onChange: (bounds: number[]) => void;
}) {
  const [text, setText] = useState(() => value.join(', '));
  const emitted = useRef(value.join(', '));

  const joined = value.join(', ');
  if (joined !== emitted.current) {
    emitted.current = joined;
    setText(joined);
  }

  const commit = (next: string) => {
    setText(next);
    const bounds = next
      .split(/[,，\s]+/)
      .map(part => Number(part))
      .filter(num => Number.isFinite(num))
      .sort((a, b) => a - b);
    if (!bounds.length) return;
    emitted.current = bounds.join(', ');
    onChange(bounds);
  };

  return (
    <input
      className="control"
      value={text}
      placeholder={placeholder}
      onChange={event => commit(event.target.value)}
    />
  );
}

/** 区间边界要保留用户正在输入的文本（比如刚敲的逗号），所以单独管一份本地状态 */
function DistributionSection({
  config,
  options,
  onPatch,
}: {
  config: PluginConfig;
  options: { id: string; label: string }[];
  onPatch: (patch: Partial<PluginConfig>) => void;
}) {
  const { t } = useTranslation();
  const patch = (next: Partial<PluginConfig['distribution']>) =>
    onPatch({ distribution: { ...config.distribution, ...next } });

  return (
    <section className="field-group">
      <label className="field-label">{t('panel.distribution')}</label>

      <label className="switch">
        <input
          type="checkbox"
          checked={config.distribution.enabled}
          onChange={event => patch({ enabled: event.target.checked })}
        />
        <span>{t('panel.distributionSwitch')}</span>
      </label>

      {config.distribution.enabled && (
        <>
          <SearchSelect
            value={config.distribution.rowId}
            options={options.map(option => ({ value: option.id, label: option.label }))}
            onChange={rowId => patch({ rowId })}
          />

          <BoundsInput
            value={config.distribution.bounds}
            placeholder="0, 5, 10, 20"
            onChange={bounds => patch({ bounds })}
          />

          <p className="field-tip">{t('panel.distributionTip')}</p>
        </>
      )}
    </section>
  );
}

/** 占比列进度条：条长按占比画，颜色按区间分 */
function RatioBarSection({
  config,
  onPatch,
}: {
  config: PluginConfig;
  onPatch: (patch: Partial<PluginConfig>) => void;
}) {
  const { t } = useTranslation();
  const patch = (next: Partial<PluginConfig['ratioBar']>) =>
    onPatch({ ratioBar: { ...config.ratioBar, ...next } });

  const bounds = config.ratioBar.bounds;
  const bands = bounds.length + 1;

  return (
    <section className="field-group">
      <label className="field-label">
        {t('panel.ratioBar')}
        <span className="field-count">{config.ratioBar.enabled ? t('panel.on') : t('panel.off')}</span>
      </label>

      <label className="switch">
        <input
          type="checkbox"
          checked={config.ratioBar.enabled}
          onChange={event => patch({ enabled: event.target.checked })}
        />
        <span>{t('panel.ratioBarSwitch')}</span>
      </label>

      {config.ratioBar.enabled && (
        <>
          <label className="switch">
            <input
              type="checkbox"
              checked={config.ratioBar.colored}
              onChange={event => patch({ colored: event.target.checked })}
            />
            <span>{t('panel.ratioBarColored')}</span>
          </label>

          {config.ratioBar.colored && (
            <>
              <BoundsInput value={bounds} placeholder="0, 10, 20, 30" onChange={next => patch({ bounds: next })} />

              <div className="band-legend">
                {Array.from({ length: bands }, (_, index) => (
                  <span className="band-item" key={index}>
                    <i style={{ background: RATIO_BAND_COLORS[Math.min(index, RATIO_BAND_COLORS.length - 1)] }} />
                    {bandLabel(index, bounds)}
                  </span>
                ))}
              </div>

              <p className="field-tip">{t('panel.ratioBarTip')}</p>
            </>
          )}
        </>
      )}
    </section>
  );
}

/** 第 index 段的区间文案，和 ratioBandIndex 的口径保持一致 */
function bandLabel(index: number, bounds: number[]): string {
  if (!bounds.length) return t('band.all');
  if (index === 0) return t('band.lt', { value: trim(bounds[0]) });
  if (index >= bounds.length) return t('band.gte', { value: trim(bounds[bounds.length - 1]) });
  return t('band.range', { from: trim(bounds[index - 1]), to: trim(bounds[index]) });
}

function trim(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 10) / 10);
}


export function ConfigPanel({
  config,
  tables,
  categories,
  ranges,
  saving,
  saved,
  onPatch,
  onTableChange,
  onSave,
}: Props) {
  const { t } = useTranslation();

  if (!config) {
    return (
      <aside className="panel">
        <div className="panel-empty">{t('panel.empty')}</div>
      </aside>
    );
  }

  const numberFields = categories.filter(isNumericField);
  const groupFields = categories.filter(isGroupableField);
  // 展示列只放文本/选项类字段，数值字段放进来没有意义
  const displayFields = groupFields.filter(field => !isNumericField(field));

  const nameOf = (fieldId: string) =>
    categories.find(field => field.fieldId === fieldId)?.fieldName ?? fieldId;

  const rowLabel = (row: RowConfig) =>
    row.label || (row.kind === 'diff' ? `${nameOf(row.fieldId)} − ${nameOf(row.subtrahendId)}` : nameOf(row.fieldId));

  /* 指标行也用同一个选择器：字段多了照样能搜，顺带带上字段类型图标 */
  const metricOptions = config.rows.map(row => ({
    value: row.id,
    label: rowLabel(row),
    fieldType: categories.find(field => field.fieldId === row.fieldId)?.fieldType,
  }));

  const patchRow = (id: string, patch: Partial<RowConfig>) => {
    onPatch({ rows: config.rows.map(row => (row.id === id ? { ...row, ...patch } : row)) });
  };

  const removeRow = (id: string) => {
    const rows = config.rows.filter(row => row.id !== id);
    onPatch({
      rows,
      baseRowId: config.baseRowId === id ? (rows[0]?.id ?? '') : config.baseRowId,
    });
  };

  const addRow = () => {
    const used = new Set(config.rows.map(row => row.fieldId));
    const next = numberFields.find(field => !used.has(field.fieldId)) ?? numberFields[0];
    if (!next) return;
    onPatch({ rows: [...config.rows, createRow(next.fieldId)] });
  };

  const toggleDisplayField = (fieldId: string) => {
    const picked = config.displayFieldIds.includes(fieldId)
      ? config.displayFieldIds.filter(id => id !== fieldId)
      : [...config.displayFieldIds, fieldId].slice(0, 2);
    onPatch({ displayFieldIds: picked });
  };

  const addDiffRow = () => {
    if (numberFields.length < 2) return;
    const amountField =
      numberFields.find(field => /金额|销售额|收入|营收/.test(field.fieldName)) ?? numberFields[0];
    const costField =
      numberFields.find(field => /成本/.test(field.fieldName)) ?? numberFields[1];
    const row = createRow(amountField.fieldId, 'diff');
    row.subtrahendId = costField.fieldId;
    row.includeInTotal = false;
    onPatch({ rows: [...config.rows, row] });
  };

  /* ---------- 筛选维度 ---------- */

  const filterCandidates = categories.filter(
    field => field.fieldId !== config.groupFieldId && isFilterableType(field.fieldType),
  );

  const toggleFilterField = (fieldId: string) => {
    const current = config.filterFieldIds;
    const next = current.includes(fieldId)
      ? current.filter(id => id !== fieldId)
      : [...current, fieldId].slice(0, 6);
    onPatch({ filterFieldIds: next });
  };

  return (
    <aside className="panel">
      <header className="panel-head">
        <h3>{t('panel.title')}</h3>
        <span className="panel-hint">{t('panel.hint')}</span>
      </header>

      <div className="panel-body">
        <section className="field-group">
          <label className="field-label">{t('panel.table')}</label>
          <SearchSelect
            value={config.tableId}
            options={tables.map(table => ({ value: table.id, label: table.name }))}
            onChange={onTableChange}
          />
        </section>

        <section className="field-group">
          <label className="field-label">{t('panel.range')}</label>
          <select
            className="control"
            value={config.viewId || 'ALL'}
            onChange={event => onPatch({ viewId: event.target.value === 'ALL' ? '' : event.target.value })}
          >
            {ranges.map(range => {
              const isView = 'viewId' in range;
              const key = isView ? range.viewId : `ALL-${range.type}`;
              return (
                <option key={key} value={isView ? range.viewId : 'ALL'}>
                  {isView ? range.viewName || range.viewId : t('panel.rangeAll')}
                </option>
              );
            })}
          </select>
        </section>

        <section className="field-group">
          <label className="field-label">
            {t('panel.filterFields')}
            <span className="field-count">
              {config.filterFieldIds.length || t('common.auto')}
            </span>
          </label>
          <div className="chips">
            {filterCandidates.map(field => {
              const index = config.filterFieldIds.indexOf(field.fieldId);
              return (
                <button
                  key={field.fieldId}
                  type="button"
                  className={`chip ${index >= 0 ? 'chip-on' : ''}`}
                  onClick={() => toggleFilterField(field.fieldId)}
                >
                  {index >= 0 && <span className="chip-order">{index + 1}</span>}
                  {field.fieldName}
                </button>
              );
            })}
          </div>
          <p className="field-tip">{t('panel.filterFieldsTip')}</p>
        </section>

        <section className="field-group">
          <label className="field-label">{t('panel.layout')}</label>
          <div className="segmented">
            <button
              type="button"
              className={config.layout === 'horizontal' ? 'active' : ''}
              onClick={() => onPatch({ layout: 'horizontal' })}
            >
              {t('panel.layoutHorizontal')}
            </button>
            <button
              type="button"
              className={config.layout === 'vertical' ? 'active' : ''}
              onClick={() => onPatch({ layout: 'vertical' })}
            >
              {t('panel.layoutVertical')}
            </button>
          </div>
          <p className="field-tip">
            {config.layout === 'horizontal'
              ? t('panel.layoutHorizontalTip')
              : t('panel.layoutVerticalTip')}
          </p>
        </section>

        {config.layout === 'horizontal' && (
          <section className="field-group">
            <label className="field-label">{t('panel.rowDimension')}</label>
            <SearchSelect
              value={config.groupFieldId}
              placeholder={t('panel.rowDimensionPlaceholder')}
              options={groupFields.map(field => ({
                value: field.fieldId,
                label: field.fieldName,
                fieldType: field.fieldType,
              }))}
              onChange={fieldId =>
                onPatch({
                  groupFieldId: fieldId,
                  displayFieldIds: config.displayFieldIds.filter(id => id !== fieldId),
                })
              }
            />
            <p className="field-tip">{t('panel.rowDimensionTip')}</p>
          </section>
        )}

        {config.layout === 'horizontal' && (
          <section className="field-group">
            <label className="field-label">
              {t('panel.displayColumns')}
              <span className="field-count">{config.displayFieldIds.length || t('common.none')}</span>
            </label>
            <div className="chips">
              {displayFields
                .filter(field => field.fieldId !== config.groupFieldId)
                .map(field => (
                  <button
                    key={field.fieldId}
                    type="button"
                    className={`chip ${config.displayFieldIds.includes(field.fieldId) ? 'chip-on' : ''}`}
                    onClick={() => toggleDisplayField(field.fieldId)}
                  >
                    {field.fieldName}
                  </button>
                ))}
            </div>
            <p className="field-tip">{t('panel.displayColumnsTip')}</p>
          </section>
        )}

        {config.layout === 'horizontal' && (
          <section className="field-group">
            <label className="field-label">
              {t('panel.columnWidths')}
              <span className="field-count">
                {Object.keys(config.columnWidths).length
                  ? t('panel.columnWidthsCount', { count: Object.keys(config.columnWidths).length })
                  : t('common.auto')}
              </span>
            </label>
            {Object.keys(config.columnWidths).length > 0 && (
              <button type="button" className="ghost-btn" onClick={() => onPatch({ columnWidths: {} })}>
                {t('panel.columnWidthsReset')}
              </button>
            )}
            <p className="field-tip">{t('panel.columnWidthsTip')}</p>
          </section>
        )}

        <section className="field-group">
          <label className="field-label">{t('panel.rollup')}</label>
          <SearchSelect
            value={config.rollup}
            options={Object.entries(ROLLUP_LABEL).map(([key, label]) => ({ value: key, label: t(label) }))}
            onChange={next => onPatch({ rollup: next as RollupKey })}
          />
          <p className="field-tip">{t('panel.rollupTip')}</p>
        </section>

        <hr className="panel-divider" />

        <section className="field-group">
          <label className="field-label">
            {config.layout === 'horizontal' ? t('panel.metricsHorizontal') : t('panel.metricsVertical')}
            <span className="field-count">{config.rows.length}</span>
          </label>

          <div className="row-list">
            {config.rows.map(row => (
              <div className="row-card" key={row.id}>
                <div className="row-card-top">
                  <input
                    className="control"
                    value={row.label}
                    placeholder={rowLabel(row)}
                    onChange={event => patchRow(row.id, { label: event.target.value })}
                  />
                  <button
                    type="button"
                    className="row-del"
                    aria-label={t('panel.delete')}
                    onClick={() => removeRow(row.id)}
                    disabled={config.rows.length <= 1}
                  >
                    ×
                  </button>
                </div>

                <div className="row-card-mid">
                  <select
                    className="control control-sm"
                    value={row.kind}
                    onChange={event =>
                      patchRow(row.id, { kind: event.target.value as RowConfig['kind'] })
                    }
                  >
                    <option value="field">{t('panel.field')}</option>
                    <option value="diff">{t('panel.diff')}</option>
                  </select>

                  <SearchSelect
                    value={row.fieldId}
                    options={numberFields.map(field => ({
                      value: field.fieldId,
                      label: field.fieldName,
                      fieldType: field.fieldType,
                    }))}
                    onChange={fieldId => patchRow(row.id, { fieldId })}
                  />
                </div>

                {row.kind === 'diff' && (
                  <div className="row-card-mid">
                    <span className="row-op">−</span>
                    <SearchSelect
                      value={row.subtrahendId}
                      emptyLabel={t('panel.subtrahend')}
                      options={numberFields.map(field => ({
                        value: field.fieldId,
                        label: field.fieldName,
                        fieldType: field.fieldType,
                      }))}
                      onChange={subtrahendId => patchRow(row.id, { subtrahendId })}
                    />
                  </div>
                )}

                {config.layout === 'vertical' && (
                  <label className="row-flag">
                    <input
                      type="checkbox"
                      checked={row.includeInTotal !== false}
                      onChange={event => patchRow(row.id, { includeInTotal: event.target.checked })}
                    />
                    <span>{t('panel.includeTotal')}</span>
                  </label>
                )}
              </div>
            ))}
          </div>

          <div className="row-actions">
            <button type="button" className="ghost-btn" onClick={addRow}>
              ＋ {t('panel.addMetric')}
            </button>
            <button type="button" className="ghost-btn" onClick={addDiffRow}>
              ＋ {t('panel.addDiff')}
            </button>
          </div>
        </section>

        <section className="field-group">
          <label className="field-label">{t('panel.baseRow')}</label>
          <SearchSelect
            value={config.baseRowId || config.rows[0]?.id || ''}
            options={metricOptions}
            onChange={baseRowId => onPatch({ baseRowId })}
          />
          <p className="field-tip">{t('panel.baseRowTip')}</p>
        </section>

        <section className="field-group">
          <label className="field-label">
            {t('panel.sort')}
            <span className="field-count">
              {config.sortByRatio
                ? config.sortOrder === 'asc'
                  ? t('panel.sortAsc')
                  : t('panel.sortDesc')
                : t('panel.sortOff')}
            </span>
          </label>

          <label className="switch">
            <input
              type="checkbox"
              checked={config.sortByRatio}
              onChange={event => onPatch({ sortByRatio: event.target.checked })}
            />
            <span>{t('panel.sortByRatio')}</span>
          </label>

          {config.sortByRatio && (
            <>
              <SearchSelect
                value={config.sortRowId}
                emptyLabel={t('panel.sortFollowBase')}
                options={metricOptions}
                onChange={sortRowId => onPatch({ sortRowId })}
              />

              <div className="segmented">
                <button
                  type="button"
                  className={config.sortOrder === 'desc' ? 'active' : ''}
                  onClick={() => onPatch({ sortOrder: 'desc' })}
                >
                  {t('panel.sortDescBtn')}
                </button>
                <button
                  type="button"
                  className={config.sortOrder === 'asc' ? 'active' : ''}
                  onClick={() => onPatch({ sortOrder: 'asc' })}
                >
                  {t('panel.sortAscBtn')}
                </button>
              </div>
            </>
          )}

          <p className="field-tip">{t('panel.sortTip')}</p>
        </section>

        <RatioBarSection config={config} onPatch={onPatch} />

        {config.layout === 'horizontal' && (
          <DistributionSection
            config={config}
            options={config.rows.map(row => ({ id: row.id, label: rowLabel(row) }))}
            onPatch={onPatch}
          />
        )}

        <hr className="panel-divider" />

        <section className="field-group">
          <label className="field-label">{t('panel.titleField')}</label>
          <input
            className="control"
            value={config.title}
            placeholder={t('panel.titlePlaceholder')}
            onChange={event => onPatch({ title: event.target.value })}
          />
        </section>

        <section className="field-group">
          <label className="field-label">{t('panel.value')}</label>
          <div className="row">
            <select
              className="control"
              value={config.unit}
              onChange={event => onPatch({ unit: event.target.value as PluginConfig['unit'] })}
            >
              <option value="none">{t('panel.unitNone')}</option>
              <option value="wan">{t('panel.unitWan')}</option>
            </select>
            <select
              className="control control-sm"
              value={String(config.decimals)}
              onChange={event => onPatch({ decimals: Number(event.target.value) })}
            >
              {[0, 1, 2].map(value => (
                <option key={value} value={value}>
                  {t('panel.decimalsOption', { count: value })}
                </option>
              ))}
            </select>
          </div>
        </section>

        <section className="field-group">
          <label className="field-label">{t('panel.ratioDecimals')}</label>
          <select
            className="control"
            value={String(config.ratioDecimals)}
            onChange={event => onPatch({ ratioDecimals: Number(event.target.value) })}
          >
            {[0, 1, 2].map(value => (
              <option key={value} value={value}>
                {t('panel.digitsOption', { count: value })}
              </option>
            ))}
          </select>
        </section>

        <section className="field-group">
          {config.layout === 'vertical' && (
            <label className="switch">
              <input
                type="checkbox"
                checked={config.showBar}
                onChange={event => onPatch({ showBar: event.target.checked })}
              />
              <span>{t('panel.bar')}</span>
            </label>
          )}
          <label className="switch">
            <input
              type="checkbox"
              checked={config.showTotal}
              onChange={event => onPatch({ showTotal: event.target.checked })}
            />
            <span>{t('panel.totalRow')}</span>
          </label>
          <label className="switch">
            <input
              type="checkbox"
              checked={config.negativeRed}
              onChange={event => onPatch({ negativeRed: event.target.checked })}
            />
            <span>{t('panel.negativeRed')}</span>
          </label>
          <p className="field-tip">
            {config.layout === 'horizontal'
              ? t('panel.totalTipHorizontal')
              : t('panel.totalTipVertical')}
          </p>
        </section>

        <section className="field-group">
          <label className="field-label">{t('panel.accent')}</label>
          <div className="swatches">
            {ACCENT_PRESETS.map(color => (
              <button
                key={color}
                type="button"
                aria-label={color}
                className={`swatch ${config.accent.toLowerCase() === color.toLowerCase() ? 'swatch-on' : ''}`}
                style={{ background: color }}
                onClick={() => onPatch({ accent: color })}
              />
            ))}
          </div>
        </section>
      </div>

      <footer className="panel-foot">
        <button type="button" className="save-btn" onClick={onSave} disabled={saving}>
          {saving ? t('panel.saving') : saved ? t('panel.saved') : t('panel.save')}
        </button>
      </footer>
    </aside>
  );
}
