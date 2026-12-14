import type { IData, IDataItem } from '@lark-base-open/js-sdk';
import type { PluginConfig, RollupKey, RowConfig, SortState } from './types';
import { t } from '../i18n';

export interface MetricRef {
  fieldId: string;
  rollup: RollupKey;
}

/** 把所有行用到的字段摊平成 series 列表，同一个字段只算一次 */
export function collectMetrics(rows: RowConfig[], rollup: RollupKey): MetricRef[] {
  const seen = new Set<string>();
  const metrics: MetricRef[] = [];

  const push = (fieldId: string | undefined) => {
    if (!fieldId) return;
    const key = `${fieldId}|${rollup}`;
    if (seen.has(key)) return;
    seen.add(key);
    metrics.push({ fieldId, rollup });
  };

  rows.forEach(row => {
    push(row.fieldId);
    if (row.kind === 'diff') push(row.subtrahendId);
  });

  return metrics;
}

function toNumber(item: IDataItem | undefined): number {
  const raw = item?.value;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (typeof raw === 'string') {
    const num = Number(raw.replace(/,/g, ''));
    return Number.isFinite(num) ? num : 0;
  }
  return 0;
}

/**
 * 宿主返回「行 × 指标」二维数组。表格不分组，正常只有一行；
 * 万一宿主按维度返回了多行，这里按列求和，保证总量对得上。
 */
export function columnTotals(data: IData | undefined, seriesCount: number): number[] {
  const totals = new Array(seriesCount).fill(0) as number[];
  const rows = Array.isArray(data) ? data : [];

  rows.forEach(row => {
    if (!Array.isArray(row) || row.length === 0) return;
    // 个别版本会把分组标签塞进行首，按列数反推偏移量
    const offset = Math.max(0, row.length - seriesCount);
    const cells = row.slice(offset);
    cells.forEach((cell, index) => {
      if (index < seriesCount) totals[index] += toNumber(cell);
    });
  });

  return totals;
}

export interface TableRowResult {
  id: string;
  label: string;
  value: number;
  ratio: number | null;
  isBase: boolean;
}

export interface TableResult {
  rows: TableRowResult[];
  baseLabel: string;
  baseValue: number;
  total: number;
}

export function computeTable(
  config: PluginConfig,
  data: IData | undefined,
  nameOf: (fieldId: string) => string,
): TableResult {
  const metrics = collectMetrics(config.rows, config.rollup);
  const totals = columnTotals(data, metrics.length);
  const columnOf = new Map<string, number>();
  metrics.forEach((metric, index) => columnOf.set(`${metric.fieldId}|${metric.rollup}`, index));

  const valueOf = (fieldId: string | undefined): number => {
    if (!fieldId) return 0;
    const index = columnOf.get(`${fieldId}|${config.rollup}`);
    return index === undefined ? 0 : totals[index] ?? 0;
  };

  const rawRows = config.rows.map(row => ({
    id: row.id,
    label:
      row.label ||
      (row.kind === 'diff'
        ? `${nameOf(row.fieldId)} − ${nameOf(row.subtrahendId)}`
        : nameOf(row.fieldId)),
    value: row.kind === 'diff' ? valueOf(row.fieldId) - valueOf(row.subtrahendId) : valueOf(row.fieldId),
  }));

  const base = rawRows.find(row => row.id === config.baseRowId) ?? rawRows[0];
  const baseValue = base?.value ?? 0;

  const rows: TableRowResult[] = rawRows.map(row => ({
    ...row,
    ratio: baseValue !== 0 ? row.value / baseValue : null,
    isBase: row.id === base?.id,
  }));

  const sorted = config.sortByRatio
    ? [...rows].sort((a, b) => {
        if (a.ratio === null && b.ratio === null) return 0;
        if (a.ratio === null) return 1;
        if (b.ratio === null) return -1;
        return config.sortOrder === 'asc' ? a.ratio - b.ratio : b.ratio - a.ratio;
      })
    : rows;

  // 合计只累加勾了「计入合计」的行，避免金额与毛利额被重复相加
  const included = new Set(config.rows.filter(row => row.includeInTotal !== false).map(row => row.id));
  const total = rows.reduce((sum, row) => (included.has(row.id) ? sum + row.value : sum), 0);

  return { rows: sorted, baseLabel: base?.label ?? '—', baseValue, total };
}

/**
 * 横向布局：宿主按行维度分组后，每行是一组，列是指标。
 * 个别版本会把分组标签塞进行首，按列数反推偏移量。
 */
export interface PivotGroupRow {
  /** 每个分组维度一个值，第 0 个是行维度，后面是展示列 */
  head: string[];
  label: string;
  values: number[];
}

export function normalizeGroups(data: IData | undefined, seriesCount: number): PivotGroupRow[] {
  const rows = Array.isArray(data) ? data : [];

  return rows
    .filter(row => Array.isArray(row) && row.length > 0)
    .map((row, index) => {
      const offset = Math.max(0, row.length - seriesCount);
      const cells = offset > 0 ? row.slice(offset) : row;

      // 分组值可能作为独立单元格返回（每个维度一个），也可能只有 groupKey
      let head = row
        .slice(0, offset)
        .map(cell => String(cell?.text ?? cell?.value ?? '').trim());

      if (!head.length) {
        const fromKey = row.find(cell => cell?.groupKey)?.groupKey;
        if (fromKey) head = [String(fromKey)];
      }

      const label = head[0] || row[0]?.text || t('table.rowN', { n: index + 1 });
      return { head, label: String(label), values: cells.map(cell => toNumber(cell)) };
    });
}

export interface PivotMetric {
  id: string;
  label: string;
}

export interface PivotRow {
  label: string;
  /** 展示列的值，长度与 displayFieldIds 一致 */
  dims: string[];
  values: number[];
  ratios: (number | null)[];
}

export interface PivotResult {
  metrics: PivotMetric[];
  rows: PivotRow[];
  totals: number[];
  totalRatios: (number | null)[];
  baseLabel: string;
  /** 当前排序落在哪个指标列、什么方向；null 表示没排序 */
  sort: { index: number; order: SortState['order']; byValue: boolean } | null;
}

export function computePivot(
  config: PluginConfig,
  data: IData | undefined,
  nameOf: (fieldId: string) => string,
  sort?: SortState | null,
): PivotResult {
  const refs = collectMetrics(config.rows, config.rollup);
  const columnOf = new Map<string, number>();
  refs.forEach((metric, index) => columnOf.set(`${metric.fieldId}|${metric.rollup}`, index));

  const groups = normalizeGroups(data, refs.length);
  const displayCount = config.displayFieldIds.length;

  const metrics: PivotMetric[] = config.rows.map(row => ({
    id: row.id,
    label:
      row.label ||
      (row.kind === 'diff'
        ? `${nameOf(row.fieldId)} − ${nameOf(row.subtrahendId)}`
        : nameOf(row.fieldId)),
  }));

  const valueOf = (values: number[], fieldId: string | undefined): number => {
    if (!fieldId) return 0;
    const index = columnOf.get(`${fieldId}|${config.rollup}`);
    return index === undefined ? 0 : values[index] ?? 0;
  };

  const baseIndex = Math.max(
    0,
    config.rows.findIndex(row => row.id === config.baseRowId),
  );

  const rows: PivotRow[] = groups.map(group => {
    const values = config.rows.map(row =>
      row.kind === 'diff'
        ? valueOf(group.values, row.fieldId) - valueOf(group.values, row.subtrahendId)
        : valueOf(group.values, row.fieldId),
    );
    const baseValue = values[baseIndex] ?? 0;
    return {
      label: group.label,
      dims: Array.from({ length: displayCount }, (_, index) => group.head[index + 1] ?? ''),
      values,
      ratios: values.map(value => (baseValue !== 0 ? value / baseValue : null)),
    };
  });

  // 按指定指标的占比排序；没指定就用基准行
  const sortIndex = sort
    ? (() => {
        const found = config.rows.findIndex(row => row.id === sort.rowId);
        return found >= 0 ? found : baseIndex;
      })()
    : -1;

  /**
   * 基准列自己的占比恒等于 100%（自己除自己），按它排等于没排，
   * 所以基准列改成按汇总值排 —— 效果就是「金额最大的排前面」。
   */
  const sortByValue = sortIndex === baseIndex;
  const sortKeyOf = (row: PivotRow): number | null =>
    sortByValue ? row.values[sortIndex] ?? 0 : row.ratios[sortIndex] ?? null;

  const order = sort?.order ?? 'desc';
  const sorted = sort
    ? [...rows].sort((a, b) => {
        const left = sortKeyOf(a);
        const right = sortKeyOf(b);
        if (left === null && right === null) return 0;
        if (left === null) return 1;
        if (right === null) return -1;
        return order === 'asc' ? left - right : right - left;
      })
    : rows;

  const totals = metrics.map((_, index) =>
    rows.reduce((sum, row) => sum + (row.values[index] ?? 0), 0),
  );
  const totalBase = totals[baseIndex] ?? 0;

  return {
    metrics,
    rows: sorted,
    totals,
    totalRatios: totals.map(value => (totalBase !== 0 ? value / totalBase : null)),
    baseLabel: metrics[baseIndex]?.label ?? '—',
    sort: sort ? { index: sortIndex, order, byValue: sortByValue } : null,
  };
}

export function formatValue(value: number, decimals: number, unit: PluginConfig['unit']): string {  if (!Number.isFinite(value)) return '—';
  const scaled = unit === 'wan' ? value / 10000 : value;
  const fixed = scaled.toFixed(decimals);
  const [intPart, decimalPart] = fixed.split('.');
  const withComma = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = decimalPart ? `${withComma}.${decimalPart}` : withComma;
  return unit === 'wan' ? t('table.wan', { value: body }) : body;
}

export function formatPercent(ratio: number | null, decimals: number): string {
  if (ratio === null || !Number.isFinite(ratio)) return '—';
  return `${(ratio * 100).toFixed(decimals)}%`;
}

/** 条形宽度：超过 100% 时按 100% 画，负数不画 */
export function barWidth(ratio: number | null): number {
  if (ratio === null || !Number.isFinite(ratio) || ratio <= 0) return 0;
  return Math.min(1, ratio) * 100;
}

/* ------------------------------------------------------------------ *
 * 占比进度条：长度按百分比，颜色按值区间
 * ------------------------------------------------------------------ */

/**
 * 分色用的色带，按段索引取：低于第一个分界点 = 第 0 段。
 * 默认分界点 0/10/20/30 → 红（负值）/ 橙 / 黄 / 蓝 / 绿。
 */
export const RATIO_BAND_COLORS = ['#F53F3F', '#FF7D00', '#FFC53D', '#3370FF', '#00B42A', '#14C9C9'];

/** 落在第几段：percent 超过几个分界点就是第几段 */
export function ratioBandIndex(percent: number, bounds: number[]): number {
  let index = 0;
  for (const bound of bounds) {
    if (percent >= bound) index += 1;
    else break;
  }
  return Math.min(index, RATIO_BAND_COLORS.length - 1);
}

export function ratioBandColor(ratio: number | null, bounds: number[]): string {
  if (ratio === null || !Number.isFinite(ratio)) return RATIO_BAND_COLORS[0];
  return RATIO_BAND_COLORS[ratioBandIndex(ratio * 100, bounds)];
}

/** 进度条长度（%），负值不画 */
export function ratioBarWidth(ratio: number | null): number {
  return barWidth(ratio);
}

/* ------------------------------------------------------------------ *
 * 区间分布：某个指标的占比落在各区间里的行数
 * ------------------------------------------------------------------ */

export interface DistributionBucket {
  label: string;
  count: number;
  /** 占参与统计的行数比例 */
  share: number;
}

function trimNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(Math.round(value * 10) / 10);
}

/**
 * 把每行的占比按边界切桶。边界单位是 %，例如 [0,5,10,20] 会切成
 * (<0) (0~5) (5~10) (10~20) (≥20) 五段，左闭右开。
 */
export function computeDistribution(
  rows: PivotRow[],
  metricIndex: number,
  bounds: number[],
): DistributionBucket[] {
  const edges = [...bounds].filter(Number.isFinite).sort((a, b) => a - b);

  const ranges = edges.length
    ? [
        { min: Number.NEGATIVE_INFINITY, max: edges[0] },
        ...edges.slice(0, -1).map((edge, index) => ({ min: edge, max: edges[index + 1] })),
        { min: edges[edges.length - 1], max: Number.POSITIVE_INFINITY },
      ]
    : [{ min: Number.NEGATIVE_INFINITY, max: Number.POSITIVE_INFINITY }];

  const counts = new Array(ranges.length).fill(0) as number[];
  let total = 0;

  rows.forEach(row => {
    const ratio = row.ratios[metricIndex];
    if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return;
    total += 1;
    const percent = ratio * 100;
    const index = ranges.findIndex(range => percent >= range.min && percent < range.max);
    if (index >= 0) counts[index] += 1;
  });

  return ranges.map((range, index) => {
    let label: string;
    if (!edges.length) {
      label = t('band.all');
    } else if (index === 0) {
      label = t('band.lt', { value: trimNumber(edges[0]) });
    } else if (index === ranges.length - 1) {
      label = t('band.gte', { value: trimNumber(edges[edges.length - 1]) });
    } else {
      label = t('band.range', { from: trimNumber(range.min), to: trimNumber(range.max) });
    }
    return { label, count: counts[index], share: total ? counts[index] / total : 0 };
  });
}
