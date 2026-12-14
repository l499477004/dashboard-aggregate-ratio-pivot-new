import {
  DATA_SOURCE_SORT_TYPE,
  FieldType,
  GroupMode,
  ORDER,
  Rollup,
  SourceType,
  type ICategory,
  type IDataCondition,
  type IDataRange,
} from '@lark-base-open/js-sdk';
import type { DistributionConfig, PluginConfig, RatioBarConfig, RollupKey, RowConfig } from './types';
import { collectMetrics } from './table';
import { t } from '../i18n';

export const ACCENT_PRESETS = ['#3370FF', '#14C9C9', '#FF7D00', '#F53F3F', '#7816FF', '#00B42A'];

/** 聚合方式的 i18n key，渲染时再翻译（配置里只存 SUM/AVERAGE 这种稳定值） */
export const ROLLUP_LABEL: Record<RollupKey, string> = {
  SUM: 'rollup.SUM',
  AVERAGE: 'rollup.AVERAGE',
  MAX: 'rollup.MAX',
  MIN: 'rollup.MIN',
};

const AMOUNT_HINTS = /金额|销售额|收入|营收|成本|费用|费|毛利|利润|支出|回款|应收/;
/** 行级比率字段（毛利率、各项占比、客单价……）求和没有意义，默认不当指标 */
const RATIO_LIKE = /占比|率|单价|均价|价值|时长|天数/;
const BASE_HINTS = /成交金额|销售额|实际金额|下单金额|收入|营收/;

export function isNumericField(field: ICategory | undefined): boolean {
  if (!field) return false;
  return [FieldType.Number, FieldType.Currency, FieldType.Progress, FieldType.Formula].includes(
    field.fieldType,
  );
}

export function isGroupableField(field: ICategory | undefined): boolean {
  if (!field) return false;
  return [
    FieldType.Text,
    FieldType.SingleSelect,
    FieldType.MultiSelect,
    FieldType.Number,
    FieldType.Lookup,
    FieldType.Formula,
  ].includes(field.fieldType);
}

/** 展示列优先级：店铺 > 一级类目 > 品牌 > 二级类目 > SPU > 三级类目 */
const DISPLAY_PRIORITY = [/店铺|门店/, /一级类目/, /品牌/, /二级类目/, /SPU/, /三级类目|品类|分类/];

/** 选数据范围：优先按 viewId 匹配视图，找不到就退回全部数据 */
export function resolveDataRange(config: PluginConfig, ranges: IDataRange[]): IDataRange {
  if (config.viewId) {
    const matched = ranges.find(
      (item): item is Extract<IDataRange, { viewId: string }> =>
        'viewId' in item && item.viewId === config.viewId,
    );
    if (matched) return matched;
  }
  return { type: SourceType.ALL };
}

/**
 * 把插件配置翻译成宿主能算的数据条件。
 * 横向布局按行维度（SKU）分组，宿主返回「每个 SKU 一行 × 每指标一列」；
 * 纵向布局不分组，返回单行汇总。
 */
export function buildCondition(config: PluginConfig, ranges: IDataRange[]): IDataCondition {
  const metrics = collectMetrics(config.rows, config.rollup);
  const useGroup = config.layout === 'horizontal' && Boolean(config.groupFieldId);

  // 行维度排第一位，展示列跟在后面，宿主按这个顺序返回分组值
  const groupFieldIds = useGroup
    ? [config.groupFieldId, ...config.displayFieldIds].filter(
        (fieldId, index, list) => Boolean(fieldId) && list.indexOf(fieldId) === index,
      )
    : [];

  return {
    tableId: config.tableId,
    dataRange: resolveDataRange(config, ranges),
    series: metrics.map(metric => ({
      fieldId: metric.fieldId,
      rollup: metric.rollup as Rollup,
    })),
    ...(groupFieldIds.length
      ? {
          groups: groupFieldIds.map(fieldId => ({
            fieldId,
            mode: GroupMode.INTEGRATED,
            sort: { sortType: DATA_SOURCE_SORT_TYPE.GROUP, order: ORDER.ASCENDING },
          })),
        }
      : {}),
  };
}

let rowSeq = 0;

export function createRow(fieldId: string, kind: RowConfig['kind'] = 'field'): RowConfig {
  rowSeq += 1;
  return {
    id: `row_${Date.now().toString(36)}_${rowSeq}`,
    kind,
    label: '',
    fieldId,
    subtrahendId: '',
    includeInTotal: true,
  };
}

/** 首次添加插件时给一份能直接出数的默认配置 */
export function buildDefaultConfig(tableId: string, categories: ICategory[]): PluginConfig {
  const numbers = categories.filter(isNumericField);
  // 行级比率字段（毛利率、各项占比）不能直接求和，先剔掉
  const clean = numbers.filter(field => !RATIO_LIKE.test(field.fieldName));
  const amountLike = clean.filter(field => AMOUNT_HINTS.test(field.fieldName));
  const pool = amountLike.length ? amountLike : clean;
  // 按业务优先级排序：成交金额 > 下单金额 > 成本 > 毛利 > 推广 > 其他费用
  const rank = (name: string) => {
    if (BASE_HINTS.test(name)) return 0;
    if (/下单金额/.test(name)) return 1;
    if (/成本/.test(name)) return 2;
    if (/毛利|利润/.test(name)) return 3;
    if (/推广|广告|京准通/.test(name)) return 4;
    return 5;
  };
  const picks = [...pool].sort((a, b) => rank(a.fieldName) - rank(b.fieldName)).slice(0, 6);

  const rows: RowConfig[] = picks.map(field => createRow(field.fieldId));

  // 合计默认只汇总支出类行，金额/毛利类行不计入，避免重复计算
  const nameOfField = (fieldId: string) =>
    categories.find(field => field.fieldId === fieldId)?.fieldName ?? '';
  rows.forEach(row => {
    row.includeInTotal = !/金额|销售额|收入|营收|毛利|利润/.test(nameOfField(row.fieldId));
  });

  // 没有毛利字段但有「金额 + 成本」时，补一行差值，直接得到毛利额
  const hasGross = numbers.some(field => /毛利|利润/.test(field.fieldName));
  const amountField = numbers.find(field => BASE_HINTS.test(field.fieldName));
  const costField = numbers.find(field => /成本/.test(field.fieldName));
  if (!hasGross && amountField && costField) {
    const diffRow = createRow(amountField.fieldId, 'diff');
    diffRow.subtrahendId = costField.fieldId;
    diffRow.label = t('config.grossProfit');
    diffRow.includeInTotal = false;
    rows.splice(1, 0, diffRow);
  }

  // 基准优先取成交金额这类总额字段，并把它排到第一行
  const baseIndex = Math.max(
    0,
    rows.findIndex(row => BASE_HINTS.test(nameOfField(row.fieldId))),
  );
  const [baseRow] = rows.splice(baseIndex, 1);
  if (baseRow) rows.unshift(baseRow);

  // 行维度优先找 SKU/商品类字段，找不到就取第一个可分组字段
  const groupCandidates = categories.filter(isGroupableField);
  const groupField =
    groupCandidates.find(field => /SKU|sku|编码|商品|货号|款号/.test(field.fieldName)) ??
    groupCandidates[0];

  // 分布统计默认看毛利额占比，没有毛利行就退到第一个非基准行
  const grossRow = rows.find(row => /毛利|利润/.test(row.label || nameOfField(row.fieldId)));
  const distRow = grossRow ?? rows[1] ?? rows[0];

  // 展示列默认挑店铺、类目这类描述字段，排除行维度本身和数值字段
  const displayFieldIds = groupCandidates
    .filter(field => field.fieldId !== groupField?.fieldId && !isNumericField(field))
    .map(field => ({
      field,
      priority: DISPLAY_PRIORITY.findIndex(pattern => pattern.test(field.fieldName)),
    }))
    .filter(item => item.priority >= 0)
    .sort((a, b) => a.priority - b.priority)
    .slice(0, 2)
    .map(item => item.field.fieldId);
  return {
    version: 2,
    title: '',
    tableId,
    viewId: '',
    layout: 'horizontal',
    groupFieldId: groupField?.fieldId ?? '',
    displayFieldIds,
    rollup: 'SUM',
    rows,
    filterFieldIds: [],
    distribution: {
      enabled: rows.length > 1,
      rowId: distRow?.id ?? '',
      bounds: [0, 5, 10, 20],
    },
    baseRowId: baseRow?.id ?? '',
    decimals: 0,
    ratioDecimals: 1,
    unit: 'none',
    showBar: true,
    showTotal: true,
    sortByRatio: true,
    sortRowId: '',
    sortOrder: 'desc',
    ratioBar: { enabled: true, colored: true, bounds: DEFAULT_RATIO_BOUNDS },
    columnWidths: {},
    negativeRed: true,
    accent: ACCENT_PRESETS[0],
  };
}

const CUSTOM_KEY = 'ratioTable';

export function serializeConfig(config: PluginConfig): Record<string, unknown> {
  return { [CUSTOM_KEY]: config };
}

/** 宿主里读回来的 customConfig 不可信，逐字段兜底 */
export function parseCustomConfig(custom: Record<string, unknown> | undefined): PluginConfig | null {
  const raw = custom?.[CUSTOM_KEY] as Partial<PluginConfig> | undefined;
  if (!raw || typeof raw !== 'object' || !raw.tableId) return null;
  if (raw.version !== 2) return null;

  const rows = Array.isArray(raw.rows)
    ? raw.rows
        .filter((row): row is RowConfig => Boolean(row) && typeof row === 'object' && Boolean(row.fieldId))
        .map(row => ({
          id: typeof row.id === 'string' && row.id ? row.id : createRow(row.fieldId).id,
          kind: row.kind === 'diff' ? ('diff' as const) : ('field' as const),
          label: typeof row.label === 'string' ? row.label : '',
          fieldId: row.fieldId,
          subtrahendId: typeof row.subtrahendId === 'string' ? row.subtrahendId : '',
          includeInTotal: row.includeInTotal !== false,
        }))
    : [];

  if (!rows.length) return null;

  return {
    version: 2,
    title: typeof raw.title === 'string' ? raw.title : '',
    tableId: raw.tableId,
    viewId: typeof raw.viewId === 'string' ? raw.viewId : '',
    layout: raw.layout === 'vertical' ? 'vertical' : 'horizontal',
    groupFieldId: typeof raw.groupFieldId === 'string' ? raw.groupFieldId : '',
    displayFieldIds: Array.isArray(raw.displayFieldIds)
      ? raw.displayFieldIds.filter((fieldId): fieldId is string => typeof fieldId === 'string')
      : [],
    rollup: normalizeRollup(raw.rollup),
    rows,
    filterFieldIds: Array.isArray(raw.filterFieldIds)
      ? raw.filterFieldIds.filter((fieldId): fieldId is string => typeof fieldId === 'string')
      : [],
    distribution: parseDistribution(raw.distribution),
    baseRowId: typeof raw.baseRowId === 'string' ? raw.baseRowId : rows[0].id,
    decimals: clampInt(raw.decimals, 0, 4, 0),
    ratioDecimals: clampInt(raw.ratioDecimals, 0, 4, 1),
    unit: raw.unit === 'wan' ? 'wan' : 'none',
    showBar: raw.showBar !== false,
    showTotal: raw.showTotal === true,
    sortByRatio: raw.sortByRatio === true,
    sortRowId: typeof raw.sortRowId === 'string' ? raw.sortRowId : '',
    sortOrder: raw.sortOrder === 'asc' ? 'asc' : 'desc',
    ratioBar: parseRatioBar(raw.ratioBar),
    columnWidths: parseColumnWidths(raw.columnWidths),
    negativeRed: raw.negativeRed !== false,
    accent:
      typeof raw.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.accent)
        ? raw.accent
        : ACCENT_PRESETS[0],
  };
}

function normalizeRollup(value: unknown): RollupKey {
  return value === 'AVERAGE' || value === 'MAX' || value === 'MIN' ? value : 'SUM';
}

const DEFAULT_BOUNDS = [0, 5, 10, 20];
/** 进度条分色默认按 0/10/20/30 切四段，负值单独一段 */
const DEFAULT_RATIO_BOUNDS = [0, 10, 20, 30];

/** 老配置没有这个字段，默认给一份能直接出数的分布设置 */
function parseDistribution(value: unknown): DistributionConfig {
  const raw = (value ?? {}) as Partial<DistributionConfig>;
  const bounds = Array.isArray(raw.bounds)
    ? raw.bounds
        .filter((item): item is number => typeof item === 'number' && Number.isFinite(item))
        .sort((a, b) => a - b)
    : DEFAULT_BOUNDS;
  return {
    enabled: raw.enabled !== false,
    rowId: typeof raw.rowId === 'string' ? raw.rowId : '',
    bounds: bounds.length ? bounds : DEFAULT_BOUNDS,
  };
}

function parseRatioBar(value: unknown): RatioBarConfig {
  const raw = (value ?? {}) as Partial<RatioBarConfig>;
  const bounds = Array.isArray(raw.bounds)
    ? raw.bounds
        .filter((item): item is number => typeof item === 'number' && Number.isFinite(item))
        .sort((a, b) => a - b)
    : DEFAULT_RATIO_BOUNDS;
  return {
    enabled: raw.enabled !== false,
    colored: raw.colored !== false,
    bounds: bounds.length ? bounds : DEFAULT_RATIO_BOUNDS,
  };
}

/** 列宽：只收有限正数，脏数据直接丢掉，坏一个键不该把整表打回自动宽度 */
function parseColumnWidths(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object') return {};
  const out: Record<string, number> = {};
  Object.entries(value as Record<string, unknown>).forEach(([key, width]) => {
    const num = typeof width === 'number' ? width : Number(width);
    if (!key || !Number.isFinite(num) || num < 24) return;
    out[key] = Math.round(num);
  });
  return out;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}
