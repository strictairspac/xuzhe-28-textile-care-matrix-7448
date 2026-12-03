export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = { id: string; at: string; scenario: string; parameters: Parameters; inputs: string[]; result: Result }
export type Handoff = { runId: string; at: string; note: string }

/** 更改单中可被收件点修改的洗标项（与 src/domain/records.ts 的 fields 对应） */
export type ChangeFieldKey = 'wash' | 'maxWater' | 'minWater' | 'dry' | 'color' | 'weight'

/** 一张更改单里针对同一件织物的改动；changes 只包含本次修改的项 */
export type ChangeEntry = {
  itemId: string
  name?: string
  changes: Partial<Record<ChangeFieldKey, InputValue>>
}

/** 两处收件点断网期间各自导出的洗标更改单（JSON 文件的根文档） */
export type ChangeOrder = {
  kind: 'xuzhe-textile-care-change-order'
  format: 1
  /** 更改单号，全局唯一；也是重复导入去重（不重复入账）的幂等键 */
  id: string
  /** 导出该更改单的收件点名称 */
  point: string
  exportedAt: string
  operator?: string
  entries: ChangeEntry[]
}

export type ReviewCandidate = { value: InputValue; source: string; orderId: string }
export type ReviewIssue =
  | { kind: 'field'; field: string; label: string; candidates: ReviewCandidate[] }
  | { kind: 'rule'; title: string; detail: string }

/** 汇总到一件待核对织物上的一条更改来源（一张更改单对应一条） */
export type ReviewSource = { orderId: string; point: string; at: string; changes: Record<string, InputValue> }

/** 人工核对任务：同一织物的冲突项与已填选择都保存在 draft 中，新改动到达时保留 */
export type ReviewTask = {
  id: string
  itemId: string
  itemName: string
  status: 'pending' | 'resolved'
  createdAt: string
  updatedAt: string
  /** 当前仍需核对的问题（同项不同值 / 水温区间倒置 / 其它规则不符） */
  issues: ReviewIssue[]
  /** 涉及的洗标项，按字段定义顺序排列 */
  touched: string[]
  /** 核对工作表中已填的选择，按字段键保存；收到新改动时不覆盖 */
  draft: Record<string, InputValue>
  /** 累积的更改来源（来自各张更改单） */
  sources: ReviewSource[]
  /** 核对期间又收到改动的提示语 */
  notices: string[]
  resolvedAt?: string
  resolution?: Record<string, InputValue>
}

/** 已入账更改单台账：中断恢复后重试同一文件时据此去重 */
export type OrderLedgerEntry = {
  id: string
  point: string
  exportedAt: string
  importedAt: string
  fileName?: string
  entries: number
  auto: number
  review: number
}

export type MergeOutcome = {
  itemId: string
  name: string
  fields: string[]
  orderIds: string[]
}
export type ReviewOutcome = { itemId: string; name: string; reasons: string[] }
export type ReviewUpdateOutcome = { itemId: string; name: string; notice: string }
export type UnmatchedOutcome = { itemId: string; name?: string; orderId: string }

export type IngestSummary = {
  imported: number
  duplicateIds: string[]
  auto: MergeOutcome[]
  opened: ReviewOutcome[]
  updated: ReviewUpdateOutcome[]
  unmatched: UnmatchedOutcome[]
  ledger: OrderLedgerEntry[]
}

export type State = {
  items: Item[]
  runs: Snapshot[]
  handoffs: Handoff[]
  role: Role
  orders: OrderLedgerEntry[]
  reviews: ReviewTask[]
  /**
   * 已自动合并织物的更改来源轨迹（按织物编号）。
   * 用于分批导入时把先入账的更改与后续更改放在一起裁决冲突；
   * 该织物的核对任务完成后清空，已确认的新洗标成为新基线。
   */
  trails: Record<string, ReviewSource[]>
}
