import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  CSSProperties,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import {
  formatPercent,
  formatValue,
  ratioBandColor,
  ratioBarWidth,
  type DistributionBucket,
  type PivotResult,
} from '../lib/table';
import type { PluginConfig, SortOrder } from '../lib/types';

/** 列再窄就拖不动了，也不好看 */
const MIN_COL_WIDTH = 44;

/**
 * 固定布局下「没写宽度」的列分不到剩余空间（会被压成 0），
 * 所以恢复单列时给一个按列类型的默认宽度，而不是真的清空。
 */
function defaultWidth(key: string): number {
  if (key === 'label') return 140;
  if (key.startsWith('dim:')) return 110;
  if (key.endsWith(':pct')) return 82;
  return 96;
}

export interface DistributionView {
  label: string;
  buckets: DistributionBucket[];
}

interface Props {
  config: PluginConfig;
  result: PivotResult;
  groupLabel: string;
  displayLabels: string[];
  /** 表格下方的占比区间分布，null 表示不显示 */
  distribution?: DistributionView | null;
  /** 点击占比表头切换排序 */
  onSort?: (metricIndex: number, order: SortOrder) => void;
  /** 拖完列宽提交一次，拖动过程中只改 DOM 不重渲染 */
  onWidthsChange?: (widths: Record<string, number>) => void;
}

export function PivotTable({
  config,
  result,
  groupLabel,
  displayLabels,
  distribution,
  onSort,
  onWidthsChange,
}: Props) {
  const { t } = useTranslation();
  const title = config.title || t('pivot.defaultTitle');
  const empty = result.rows.length === 0;
  const distTotal = distribution ? distribution.buckets.reduce((sum, item) => sum + item.count, 0) : 0;
  const distMax = distribution ? Math.max(...distribution.buckets.map(item => item.count), 1) : 1;

  const nextOrder = (metricIndex: number): SortOrder =>
    result.sort?.index === metricIndex && result.sort.order === 'desc' ? 'asc' : 'desc';

  /* 隔一个指标组叠一层极淡底色，让「哪两列属于同一个指标」一眼能看出来 */
  const alt = (index: number) => (index % 2 === 1 ? 'pt-alt' : '');

  /* ---------------- 列宽 ---------------- */

  /** 列 key 按 DOM 顺序排：行维度、展示列、每个指标的 汇总/占比 */
  const colKeys = useMemo(() => {
    const keys: string[] = ['label'];
    config.displayFieldIds.forEach((fieldId, index) => keys.push(fieldId ? `dim:${fieldId}` : `dim:${index}`));
    result.metrics.forEach(metric => {
      keys.push(`${metric.id}:val`);
      keys.push(`${metric.id}:pct`);
    });
    return keys;
  }, [config.displayFieldIds, result.metrics]);

  const widths = config.columnWidths;
  const hasWidths = Object.keys(widths).length > 0;
  const totalWidth = colKeys.reduce((sum, key) => sum + (widths[key] ?? 0), 0);

  const tableRef = useRef<HTMLTableElement | null>(null);
  const colRefs = useRef<Record<string, HTMLTableColElement | null>>({});
  const filledRef = useRef('');

  /* ---------------- 冻结列 ---------------- */

  /** 行维度 + 所有展示列都钉在左边，横向滚动时一直能看见「这行是谁」 */
  const allFrozen = 1 + displayLabels.length;
  const [frozenCount, setFrozenCount] = useState(allFrozen);
  const [frozenLefts, setFrozenLefts] = useState<number[]>([]);
  const [resizeTick, setResizeTick] = useState(0);

  /* 卡片尺寸变了（飞书拖仪表盘、全屏切换）要重新量，否则冻结列的偏移会错位 */
  useEffect(() => {
    const el = tableRef.current?.parentElement;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setResizeTick(tick => tick + 1));
    observer.observe(el);
    return () => observer.disconnect();
  }, [empty]);

  /**
   * 冻结多少列：全冻结会把窄卡片的数据区挤没（420px 宽时三列就占满了），
   * 所以按容器宽度的 55% 封顶，至少保住行维度那一列。
   */
  useLayoutEffect(() => {
    const wrap = tableRef.current?.parentElement;
    const firstRow = tableRef.current?.tHead?.rows[0];
    if (!wrap || !firstRow) return;

    const cells = Array.from(firstRow.cells).slice(0, allFrozen);
    const limit = Math.max(wrap.clientWidth * 0.5, 130);

    let acc = 0;
    let count = 0;
    for (let index = 0; index < cells.length; index += 1) {
      const width = cells[index].getBoundingClientRect().width;
      // 第一列（行维度）无论多宽都得钉住
      if (index > 0 && acc + width > limit) break;
      acc += width;
      count += 1;
    }
    setFrozenCount(Math.max(1, count));
  }, [allFrozen, widths, colKeys, resizeTick, empty, result.rows.length]);

  /**
   * 逐列累加宽度算出每列的 left 偏移。
   * 宽度可能来自拖拽后的固定布局，也可能是内容自适应，所以只能实测。
   */
  useLayoutEffect(() => {
    const firstRow = tableRef.current?.tHead?.rows[0];
    if (!firstRow) return;

    /*
     * 第一行的实际高度决定第二行 sticky 到哪。
     * 写进单独的变量而不是 --pt-head-h —— 后者是第一行自己的 height，
     * 用测量结果回写会「量多少长多少」，一路涨上去。
     */
    const row1Height = Math.round(firstRow.getBoundingClientRect().height);
    if (row1Height > 0) {
      tableRef.current?.style.setProperty('--pt-head-row1', `${row1Height}px`);
    }

    const cells = Array.from(firstRow.cells).slice(0, frozenCount);
    if (cells.length < frozenCount) return;

    let acc = 0;
    const lefts = cells.map(cell => {
      const left = Math.round(acc);
      acc += cell.getBoundingClientRect().width;
      return left;
    });

    setFrozenLefts(prev =>
      prev.length === lefts.length && prev.every((value, index) => value === lefts[index]) ? prev : lefts,
    );
  }, [frozenCount, widths, colKeys, resizeTick, empty, result.rows.length]);

  const frozenStyle = (index: number): CSSProperties | undefined =>
    index < frozenCount ? { left: frozenLefts[index] ?? 0 } : undefined;

  const frozenCls = (index: number) =>
    index < frozenCount ? `pt-frozen${index === frozenCount - 1 ? ' pt-frozen-last' : ''}` : '';

  /** 量一遍当前各列的实际宽度 —— 切固定布局之前先量，避免整表跳一下 */
  const measure = useCallback((): Record<string, number> => {
    const row = tableRef.current?.tBodies[0]?.rows[0];
    if (!row || row.cells.length !== colKeys.length) return {};
    const out: Record<string, number> = {};
    Array.from(row.cells).forEach((cell, index) => {
      const width = Math.round(cell.getBoundingClientRect().width);
      if (width > 0) out[colKeys[index]] = Math.max(MIN_COL_WIDTH, width);
    });
    return out;
  }, [colKeys]);

  /* 已经有自定义列宽时，新冒出来的列（换了指标、加了展示列）补一个宽度 */
  useLayoutEffect(() => {
    if (!hasWidths || !onWidthsChange) return;
    if (colKeys.every(key => widths[key])) return;
    const signature = colKeys.join('|');
    if (filledRef.current === signature) return;
    filledRef.current = signature;
    const measured = measure();
    const next: Record<string, number> = { ...widths };
    colKeys.forEach(key => {
      // 固定布局下量不到新列的真实宽度，退回按列类型的默认值
      if (!next[key]) next[key] = measured[key] || defaultWidth(key);
    });
    onWidthsChange(next);
  }, [colKeys, widths, hasWidths, measure, onWidthsChange]);

  const dragRef = useRef<{ key: string; startX: number; startWidth: number; next: number } | null>(null);

  const beginResize = (key: string, event: ReactPointerEvent<HTMLSpanElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!onWidthsChange) return;

    // 第一次拖：先把各列当前宽度固化下来，否则固定布局会把没宽度的列平分
    if (!hasWidths) {
      const measured = measure();
      if (Object.keys(measured).length) onWidthsChange(measured);
    }

    const startWidth = widths[key] ?? colRefs.current[key]?.getBoundingClientRect().width ?? 80;
    dragRef.current = { key, startX: event.clientX, startWidth, next: Math.round(startWidth) };
    event.currentTarget.setPointerCapture(event.pointerId);
    document.body.classList.add('pt-resizing');
  };

  const moveResize = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const width = Math.max(MIN_COL_WIDTH, Math.round(drag.startWidth + event.clientX - drag.startX));
    drag.next = width;
    const colEl = colRefs.current[drag.key];
    if (colEl) colEl.style.width = `${width}px`;
  };

  const endResize = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    document.body.classList.remove('pt-resizing');
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (drag.next !== Math.round(drag.startWidth)) {
      onWidthsChange?.({ ...widths, [drag.key]: drag.next });
    }
  };

  /** 双击把手恢复这一列的默认宽度 */
  const resetColumn = (key: string, event: ReactMouseEvent<HTMLSpanElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!widths[key]) return;
    onWidthsChange?.({ ...widths, [key]: defaultWidth(key) });
  };

  const resizer = (key: string) => (
    <span
      className="pt-resize"
      title={t('pivot.resizeTitle')}
      onPointerDown={event => beginResize(key, event)}
      onPointerMove={moveResize}
      onPointerUp={endResize}
      onPointerCancel={endResize}
      onDoubleClick={event => resetColumn(key, event)}
      onClick={event => event.stopPropagation()}
    />
  );

  /* ---------------- 占比进度条 ---------------- */

  const barOn = config.ratioBar.enabled;
  const barColor = (ratio: number | null) =>
    config.ratioBar.colored ? ratioBandColor(ratio, config.ratioBar.bounds) : 'var(--accent)';

  /* 基准列自己的占比恒等于 100%，给它画条只会每行都满格，纯噪音 */
  const baseMetricId = config.baseRowId || result.metrics[0]?.id || '';

  const ratioCell = (ratio: number | null, className: string, withBar: boolean) => (
    <td className={`pt-pct ${className}`}>
      {barOn && withBar && ratio !== null && (
        <i
          className="pt-pbar"
          style={{
            width: `${Math.round(ratioBarWidth(ratio) * 100) / 100}%`,
            background: barColor(ratio),
          }}
        />
      )}
      <span className="pt-pct-text">{formatPercent(ratio, config.ratioDecimals)}</span>
    </td>
  );

  const renderValue = (value: number) => (
    <span className={value < 0 && config.negativeRed ? 'rt-neg' : undefined}>
      {formatValue(value, config.decimals, config.unit)}
    </span>
  );

  return (
    <section className="rt">
      <header className="rt-head">
        <h2 className="rt-title" title={title}>
          {title}
        </h2>
        <span className="rt-base">
          {t('pivot.base')} <b>{result.baseLabel}</b>
        </span>
      </header>

      {empty ? (
        <div className="rt-empty">{t('pivot.empty')}</div>
      ) : (
        <div className="pt-scroll">
          <table
            className={`pt ${hasWidths ? 'pt-fixed' : ''}`}
            ref={tableRef}
            style={hasWidths && totalWidth > 0 ? { minWidth: totalWidth } : undefined}
          >
            <colgroup>
              {colKeys.map(key => (
                <col
                  key={key}
                  ref={node => {
                    colRefs.current[key] = node;
                  }}
                  style={widths[key] ? { width: `${widths[key]}px` } : undefined}
                />
              ))}
            </colgroup>

            <thead>
              {/*
                表头拆成两行等高，不用 rowSpan。
                rowSpan=2 会让第一行的高度变成两行之和，第二行 sticky 到
                top:26px 时就压进它下半截 —— 在飞书客户端的 Chromium 里
                数据会从这个缝里透出来，看起来就是「数据盖住表头」。
                两行都拆成独立单元格后高度一致，sticky 位置才算得准。
              */}
              <tr>
                <th
                  className={`pt-corner pt-frozen${frozenCount === 1 ? ' pt-frozen-last' : ''}`}
                  style={{ left: 0 }}
                >
                  <span className="pt-th-text">{groupLabel}</span>
                  {resizer('label')}
                </th>
                {displayLabels.map((label, index) => (
                  <th
                    key={`${label}-${index}`}
                    className={`pt-dim-head ${frozenCls(index + 1)}`}
                    style={frozenStyle(index + 1)}
                  >
                    <span className="pt-th-text">{label}</span>
                    {resizer(
                      config.displayFieldIds[index] ? `dim:${config.displayFieldIds[index]}` : `dim:${index}`,
                    )}
                  </th>
                ))}
                {result.metrics.map((metric, index) => (
                  <th key={metric.id} colSpan={2} className={`pt-metric ${alt(index)}`}>
                    <span className="pt-th-text">{metric.label}</span>
                  </th>
                ))}
              </tr>
              <tr>
                <th
                  className={`pt-corner-cont pt-frozen${frozenCount === 1 ? ' pt-frozen-last' : ''}`}
                  style={{ left: 0 }}
                />
                {displayLabels.map((label, index) => (
                  <th
                    key={`cont-${label}-${index}`}
                    className={`pt-dim-cont ${frozenCls(index + 1)}`}
                    style={frozenStyle(index + 1)}
                  />
                ))}
                {result.metrics.map((metric, index) => {
                  const active = result.sort?.index === index;
                  return (
                    <Fragment key={metric.id}>
                      <th className={`pt-sub ${alt(index)}`}>
                        <span className="pt-th-text">{t('pivot.summary')}</span>
                        {resizer(`${metric.id}:val`)}
                      </th>
                      <th
                        className={`pt-sub pt-sortable ${active ? 'is-sorted' : ''} ${alt(index)}`}
                        onClick={() => onSort?.(index, nextOrder(index))}
                        title={
                          active && result.sort?.byValue ? t('pivot.sortTipBase') : t('pivot.sortTip')
                        }
                      >
                        <span className="pt-th-text">
                          {t('pivot.ratio')}
                          {active && (
                            <span className="pt-sort-arrow">{result.sort?.order === 'asc' ? '▲' : '▼'}</span>
                          )}
                        </span>
                        {resizer(`${metric.id}:pct`)}
                      </th>
                    </Fragment>
                  );
                })}
              </tr>
            </thead>

            <tbody>
              {result.rows.map((row, rowIndex) => (
                <tr key={`${row.label}-${rowIndex}`}>
                  <td className={`pt-label ${frozenCls(0)}`} style={frozenStyle(0)} title={row.label}>
                    {row.label}
                  </td>
                  {displayLabels.map((label, index) => (
                    <td
                      key={`${label}-${index}`}
                      className={`pt-dim ${frozenCls(index + 1)}`}
                      style={frozenStyle(index + 1)}
                      title={row.dims[index]}
                    >
                      {row.dims[index] || '—'}
                    </td>
                  ))}
                  {result.metrics.map((metric, index) => (
                    <Fragment key={metric.id}>
                      <td className={`pt-val pt-group-start ${alt(index)}`}>
                        {renderValue(row.values[index] ?? 0)}
                      </td>
                      {ratioCell(row.ratios[index] ?? null, alt(index), metric.id !== baseMetricId)}
                    </Fragment>
                  ))}
                </tr>
              ))}
            </tbody>

            {config.showTotal && (
              <tfoot>
                <tr>
                  <td className={`pt-label ${frozenCls(0)}`} style={frozenStyle(0)}>
                    {t('pivot.total')}
                  </td>
                  {displayLabels.map((label, index) => (
                    <td
                      key={`total-${label}-${index}`}
                      className={`pt-dim ${frozenCls(index + 1)}`}
                      style={frozenStyle(index + 1)}
                    />
                  ))}
                  {result.metrics.map((metric, index) => (
                    <Fragment key={metric.id}>
                      <td className={`pt-val pt-group-start ${alt(index)}`}>
                        {renderValue(result.totals[index] ?? 0)}
                      </td>
                      <td className={`pt-pct ${alt(index)}`}>
                        <span className="pt-pct-text">
                          {formatPercent(result.totalRatios[index] ?? null, config.ratioDecimals)}
                        </span>
                      </td>
                    </Fragment>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {!empty && distribution && distribution.buckets.length > 0 && (
        <div className="dist">
          <div className="dist-head">
            <span className="dist-title">{t('pivot.distTitle', { label: distribution.label })}</span>
            <span className="dist-sub">{t('pivot.distSub', { count: distTotal.toLocaleString() })}</span>
          </div>
          <div className="dist-list">
            {distribution.buckets.map(bucket => (
              <div
                className="dist-row"
                key={bucket.label}
                title={t('pivot.distItemTip', {
                  label: bucket.label,
                  count: bucket.count,
                  share: Math.round(bucket.share * 100),
                })}
              >
                <span className="dist-label" title={bucket.label}>
                  {bucket.label}
                </span>
                <span className="dist-track">
                  <i style={{ width: `${(bucket.count / distMax) * 100}%` }} />
                </span>
                <span className="dist-count">{bucket.count}</span>
                <span className="dist-share">{Math.round(bucket.share * 100)}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
