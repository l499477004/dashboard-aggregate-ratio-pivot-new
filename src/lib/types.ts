import type { FieldType, ICategory, IData, IDataItem, IDataRange } from '@lark-base-open/js-sdk';

/** 插件运行状态，与 SDK 的 DashboardState 对齐 */
export type PluginState = 'Create' | 'Config' | 'View' | 'FullScreen';

export type RollupKey = 'SUM' | 'AVERAGE' | 'MAX' | 'MIN';

/** field = 单个数值字段；diff = 两个字段相减（如 实际金额 − 成本 = 毛利额） */
export type RowKind = 'field' | 'diff';

/** horizontal = 行是 SKU 等维度，指标横向排；vertical = 行是指标 */
export type Layout = 'horizontal' | 'vertical';

export interface RowConfig {
  id: string;
  kind: RowKind;
  /** 空字符串时按字段名自动生成 */
  label: string;
  /** field 类型用这个；diff 类型作被减数 */
  fieldId: string;
  /** 仅 diff 类型：减数 */
  subtrahendId: string;
  /** 是否计入合计行；同时有金额和毛利额时只勾支出项，避免重复计算 */
  includeInTotal: boolean;
}

/** 多值筛选：values 为空表示该字段不筛选 */
export interface FilterConfig {
  fieldId: string;
  values: string[];
}

/** 日期范围筛选，start/end 为 YYYY-MM-DD，空串表示不限 */
export interface DateFilterConfig {
  fieldId: string;
  start: string;
  end: string;
}

/**
 * 筛选状态。属于组件的运行时交互，不随配置保存 ——
 * 看板的人各自筛各自的，不该被某个人的选择固化进配置。
 */
export interface FilterState {
  filters: FilterConfig[];
  dateFilter: DateFilterConfig | null;
}

/* ------------------------------------------------------------------ *
 * 本地取数
 *
 * 飞书仪表盘的切片器不会作用到自定义插件的数据上（实测 onDataChange 不触发、
 * getData 返回全量、dataRange 里也没有 filterInfo），所以插件改成自己读记录、
 * 自己筛选、自己汇总。这一层就是给「自己算」用的最小数据结构。
 * ------------------------------------------------------------------ */

/** 单元格归一化后的值：数值字段是 number，日期是毫秒时间戳，其余是文本 */
export type CellValue = number | string | null;

export interface LocalRecord {
  id: string;
  values: Record<string, CellValue>;
}

export interface LocalField {
  fieldId: string;
  fieldName: string;
  fieldType: FieldType;
}

export interface LocalTable {
  fields: LocalField[];
  records: LocalRecord[];
}

/**
 * 表格下方的区间分布：统计某个指标的占比落在各区间里的行（SKU）有多少个。
 * 只在横向布局下有意义 —— 纵向布局只有一行汇总。
 */
export interface DistributionConfig {
  enabled: boolean;
  /** 用哪个指标行的占比分桶，空则取第一行 */
  rowId: string;
  /** 区间边界，单位 %，升序，例如 [0, 5, 10, 20] 分成 5 段 */
  bounds: number[];
}

export type SortOrder = 'desc' | 'asc';

/** 排序状态：按哪个指标的占比排。rowId 为空表示用基准行 */
export interface SortState {
  rowId: string;
  order: SortOrder;
}

/**
 * 占比列的进度条。条长按占比百分比画，颜色按区间分：
 * bounds 是分界点（单位 %），有 N 个分界点就有 N+1 段，
 * 落在第几段取 RATIO_BAND_COLORS 的第几个颜色。
 */
export interface RatioBarConfig {
  enabled: boolean;
  /** 关掉就统一用主题色 */
  colored: boolean;
  bounds: number[];
}

export interface PluginConfig {
  version: 2;
  title: string;
  tableId: string;
  /** 空字符串表示全部数据 */
  viewId: string;
  layout: Layout;
  /** 横向布局的行维度，通常是 SKU；纵向布局不用 */
  groupFieldId: string;
  /** 展示列：只跟着 SKU 一起显示，不参与计算，如类目、店铺 */
  displayFieldIds: string[];
  rollup: RollupKey;
  rows: RowConfig[];
  /**
   * 组件筛选栏要放哪些字段，按数组顺序显示。
   * 空数组表示自动推断（店铺 > 一级类目 > 二级类目 > 三级类目，最多 4 个）。
   * 只放维度，不放日期 —— 日期筛选固定用表里第一个日期字段。
   */
  filterFieldIds: string[];
  /** 表格下方的占比区间分布 */
  distribution: DistributionConfig;
  /** 作为 100% 基准的行；空则取第一行 */
  baseRowId: string;
  /** 汇总值小数位 */
  decimals: number;
  /** 占比小数位 */
  ratioDecimals: number;
  /** 金额单位：none = 原值，wan = 万元 */
  unit: 'none' | 'wan';
  showBar: boolean;
  showTotal: boolean;
  /** 是否启用排序；关掉就保持分组原始顺序 */
  sortByRatio: boolean;
  /** 按哪个指标的占比排序，空表示用基准行 */
  sortRowId: string;
  /** 升序 / 降序，默认降序 */
  sortOrder: SortOrder;
  /** 占比列进度条 */
  ratioBar: RatioBarConfig;
  /**
   * 手动拖出来的列宽，key 见 PivotTable 的 colKey：
   * label / dim:<fieldId> / <rowId>:val / <rowId>:pct。没记录的列走自动宽度。
   */
  columnWidths: Record<string, number>;
  negativeRed: boolean;
  accent: string;
}

export interface TableMeta {
  id: string;
  name: string;
}

export interface HostTheme {
  dark: boolean;
  bgColor: string;
  textColor: string;
  subTextColor: string;
  palette: string[];
}

/** 宿主能力抽象：真实 SDK 与本地 Mock 都实现这一层 */
export interface HostApi {
  readonly isMock: boolean;
  readonly state: PluginState;
  getTableList(): Promise<TableMeta[]>;
  /**
   * 字段列表。必须走 View 模块（view.getFieldMetaList）而不是 Table 模块 ——
   * 飞书发布规范明确要求，Table 模块返回顺序不稳定，配置面板里的下拉会乱跳。
   * viewId 为空或找不到时退回该表第一个视图。
   */
  getFieldList(tableId: string, viewId?: string): Promise<ICategory[]>;
  getTableDataRange(tableId: string): Promise<IDataRange[]>;
  getConfig(): Promise<PluginConfig | null>;
  saveConfig(config: PluginConfig): Promise<boolean>;
  getPreviewData(config: PluginConfig): Promise<IData>;
  getData(): Promise<IData>;
  /** 直接读表记录，插件自己筛选汇总时用 */
  loadLocalTable(tableId: string, viewId: string): Promise<LocalTable>;
  setRendered(): Promise<boolean>;
  getTheme(): Promise<HostTheme>;
  onDataChange(cb: (data: IData) => void): () => void;
  onConfigChange(cb: (config: PluginConfig | null) => void): () => void;
  onThemeChange(cb: (theme: HostTheme) => void): () => void;
}

export type { ICategory, IData, IDataItem, IDataRange };
