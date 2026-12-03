import { fields } from './records'
import { validateFields } from '../core/validation'
import type {
  ChangeEntry,
  ChangeFieldKey,
  ChangeOrder,
  IngestSummary,
  InputValue,
  Item,
  OrderLedgerEntry,
  ReviewIssue,
  ReviewSource,
  ReviewTask,
  State,
} from '../core/types'

export const CHANGE_ORDER_KIND = 'xuzhe-textile-care-change-order'
export const CHANGE_ORDER_FORMAT = 1

const fieldByKey = new Map(fields.map(field => [field.key, field]))
const changeKeys = new Set<string>(fields.map(field => field.key))

/** 两个收件点的演示身份，演示资料随领域层提供 */
export const receivingPoints = [
  { id: 'east', name: '东街收件点' },
  { id: 'west', name: '西站收件点' },
] as const

/** 比较两个填写值是否等价（数字与数字字符串视为相同） */
export function sameValue(a: InputValue, b: InputValue): boolean {
  if (Object.is(a, b)) return true
  const rawA = String(a).trim()
  const rawB = String(b).trim()
  if (rawA === rawB) return true
  const na = Number(rawA)
  const nb = Number(rawB)
  return rawA !== '' && rawB !== '' && Number.isFinite(na) && Number.isFinite(nb) && na === nb
}

export function fieldLabel(key: string): string {
  return fieldByKey.get(key)?.label ?? key
}

/** 跨字段的洗标规则：现场最低水温不得高于洗标水温上限 */
export function temperatureRuleError(values: Record<string, InputValue>): string {
  const min = Number(values.minWater)
  const max = Number(values.maxWater)
  if (Number.isFinite(min) && Number.isFinite(max) && min > max) {
    return `合并后最低水温 ${min}°C 高过洗标水温上限 ${max}°C。`
  }
  return ''
}

/** 只校验更改单中出现的项（更改单是局部补丁） */
export function validatePatch(patch: Record<string, InputValue>): string {
  for (const [key, raw] of Object.entries(patch)) {
    const field = fieldByKey.get(key)
    if (!field || !changeKeys.has(key)) return `更改单包含未知洗标项「${key}」。`
    if (field.type === 'number') {
      const value = typeof raw === 'number' ? raw : Number(String(raw).trim())
      if (!Number.isFinite(value)) return `${field.label}需要填写有效数值。`
      if (field.min !== undefined && value < field.min) return `${field.label}应至少为 ${field.min}。`
      if (field.max !== undefined && value > field.max) return `${field.label}应至多为 ${field.max}。`
    } else if (field.type === 'select') {
      const value = String(raw)
      if (!field.options?.includes(value)) return `「${field.label}」的取值「${value}」不在洗标选项内。`
    } else if (typeof raw !== 'string' || !raw.trim()) {
      return `请填写${field.label}。`
    }
  }
  return ''
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

/** 把任意来源的 JSON 文档规范化为更改单；结构不合法时抛出带中文说明的错误 */
export function normalizeOrder(raw: unknown, fallbackAt = new Date().toISOString()): ChangeOrder {
  const doc = asRecord(raw)
  if (!doc) throw new Error('更改单文件内容不是有效的 JSON 对象。')
  const id = typeof doc.id === 'string' ? doc.id.trim() : ''
  if (!id) throw new Error('更改单缺少单号 id，无法入账与去重。')
  if (!Array.isArray(doc.entries) || !doc.entries.length) throw new Error(`更改单 ${id} 没有任何织物改动条目。`)

  const entries: ChangeEntry[] = doc.entries.map((rawEntry, index) => {
    const entry = asRecord(rawEntry)
    if (!entry || typeof entry.itemId !== 'string' || !entry.itemId.trim()) {
      throw new Error(`更改单 ${id} 第 ${index + 1} 条缺少织物编号 itemId。`)
    }
    const changesRaw = asRecord(entry.changes)
    if (!changesRaw || !Object.keys(changesRaw).length) throw new Error(`更改单 ${id} 中织物 ${entry.itemId} 没有改动项。`)
    const changes: ChangeEntry['changes'] = {}
    for (const [key, value] of Object.entries(changesRaw)) {
      const field = fieldByKey.get(key)
      if (!field) throw new Error(`更改单 ${id} 中织物 ${entry.itemId} 包含未知洗标项「${key}」。`)
      if (field.type === 'number') {
        const num = typeof value === 'number' ? value : Number(String(value).trim())
        if (!Number.isFinite(num)) throw new Error(`更改单 ${id} 中织物 ${entry.itemId} 的「${field.label}」不是有效数值。`)
        changes[key as ChangeFieldKey] = num
      } else {
        changes[key as ChangeFieldKey] = String(value)
      }
    }
    const error = validatePatch(changes as Record<string, InputValue>)
    if (error) throw new Error(`更改单 ${id}（织物 ${entry.itemId}）：${error}`)
    return {
      itemId: entry.itemId.trim(),
      name: typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : undefined,
      changes,
    }
  })

  return {
    kind: CHANGE_ORDER_KIND,
    format: CHANGE_ORDER_FORMAT,
    id,
    point: typeof doc.point === 'string' && doc.point.trim() ? doc.point.trim() : '未注明收件点',
    exportedAt: typeof doc.exportedAt === 'string' && doc.exportedAt.trim() ? doc.exportedAt : fallbackAt,
    operator: typeof doc.operator === 'string' ? doc.operator : undefined,
    entries,
  }
}

/**
 * 解析更改单文件文本。支持单张更改单、更改单数组，以及 { orders: [...] } 打包文档。
 * 同一份文件里的重复单号只保留第一张。
 */
export function parseChangeOrders(text: string): ChangeOrder[] {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('文件不是合法的 JSON，请选择收件点导出的更改单（.json）。')
  }
  const candidates: unknown[] = Array.isArray(data)
    ? data
    : Array.isArray(asRecord(data)?.orders)
      ? (asRecord(data)!.orders as unknown[])
      : [data]
  const orders = candidates.map(raw => normalizeOrder(raw))
  const seen = new Set<string>()
  return orders.filter(order => {
    if (seen.has(order.id)) return false
    seen.add(order.id)
    return true
  })
}

export type FabricPlan = {
  touched: string[]
  issues: ReviewIssue[]
  draft: Record<string, InputValue>
}

/**
 * 汇总一件织物上的全部更改来源，计算合并计划：
 * - 同一字段出现多个不同值 → field 冲突，进人工核对；
 * - 各字段取值一致且合并后满足洗标规则 → 可直接合并；
 * - 合并后最低水温高于上限 → rule 问题，进人工核对。
 * previousDraft 是核对人已经填写的选择，新改动到达时原样保留。
 */
export function planFabric(item: Item, sources: ReviewSource[], previousDraft?: Record<string, InputValue>): FabricPlan {
  const proposals = new Map<string, { value: InputValue; source: string; orderId: string }[]>()
  for (const source of sources) {
    for (const [key, value] of Object.entries(source.changes)) {
      const list = proposals.get(key) ?? []
      list.push({ value, source: source.point, orderId: source.orderId })
      proposals.set(key, list)
    }
  }

  const touched = fields.map(field => field.key).filter(key => proposals.has(key))
  const issues: ReviewIssue[] = []
  const draft: Record<string, InputValue> = {}

  for (const key of touched) {
    const candidates = proposals.get(key)!
    const distinct: { value: InputValue; source: string; orderId: string }[] = []
    for (const candidate of candidates) {
      if (!distinct.some(existing => sameValue(existing.value, candidate.value))) distinct.push(candidate)
    }
    const field = fieldByKey.get(key)!
    if (distinct.length > 1) {
      issues.push({
        kind: 'field',
        field: key,
        label: field.label,
        candidates: distinct.map(candidate => ({ value: candidate.value, source: candidate.source, orderId: candidate.orderId })),
      })
    }
    const preserved = previousDraft?.[key]
    draft[key] = preserved !== undefined && preserved !== '' ? preserved : distinct[0].value
  }

  const provisional = { ...item.values, ...draft }
  const ruleDetail = temperatureRuleError(provisional)
  if (ruleDetail) {
    issues.push({ kind: 'rule', title: '合并后水温超出标签边界', detail: ruleDetail + ' 请在核对表中重新确认两项温度。' })
  }
  return { touched, issues, draft }
}

export function summarizeIssues(issues: ReviewIssue[]): string[] {
  return issues.map(issue => issue.kind === 'field'
    ? `「${issue.label}」存在不同填写值`
    : issue.title)
}

function noticeFor(order: { id: string; point: string }, at: string): string {
  const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' }).format(new Date(at))
  return `${time} 收到${order.point}的更改单 ${order.id} 的新改动，已保留你已填的选择，请按新改动再确认。`
}

/** 按织物编号（或名称）定位当前记录；离线副本与本站编号一致时直接命中 */
export function findFabric(state: State, entry: ChangeEntry): Item | undefined {
  return state.items.find(item => item.id === entry.itemId)
    ?? state.items.find(item => entry.name && item.name.trim() === entry.name.trim())
}

type PendingGroup = {
  item: Item
  orderIds: string[]
  sources: ReviewSource[]
}

/**
 * 把一批更改单合并进工作区状态（纯函数，便于重试与测试）。
 * 已入账（单号在台账中）的更改单整单跳过，保证同一张更改单不重复入账。
 * 一次调用内的多张更改单按织物汇总后统一裁决：不同项且合规才自动合并，
 * 同项不同值或水温区间倒置则生成/更新人工核对任务。
 */
export function ingestChangeOrders(
  state: State,
  orders: ChangeOrder[],
  at: string,
  fileNames: Record<string, string> = {},
): { state: State; summary: IngestSummary } {
  const duplicateIds = orders.filter(order => state.orders.some(ledger => ledger.id === order.id)).map(order => order.id)
  const fresh = orders.filter(order => !state.orders.some(ledger => ledger.id === order.id))

  const items = state.items.map(item => ({ ...item, values: { ...item.values } }))
  const reviews = state.reviews.map(task => ({
    ...task,
    issues: [...task.issues],
    touched: [...task.touched],
    draft: { ...task.draft },
    sources: [...task.sources],
    notices: [...task.notices],
  }))
  // 已自动合并织物的历史来源轨迹（分批导入时用于跨单冲突裁决）
  const trails: Record<string, ReviewSource[]> = {}
  for (const [itemId, sources] of Object.entries(state.trails ?? {})) trails[itemId] = [...sources]
  const itemById = new Map(items.map(item => [item.id, item]))
  const itemByName = new Map(items.filter(item => item.name).map(item => [item.name.trim(), item]))

  const matchItem = (entry: ChangeEntry): Item | undefined =>
    itemById.get(entry.itemId) ?? (entry.name ? itemByName.get(entry.name.trim()) : undefined)

  // 同一批更改单里，按织物聚合所有来源（保留每张单的出处）
  const groups = new Map<string, PendingGroup>()
  const unmatched: IngestSummary['unmatched'] = []
  for (const order of fresh) {
    const entries = new Map<string, ChangeEntry>()
    for (const entry of order.entries) {
      const merged = entries.get(entry.itemId)
      if (merged) entries.set(entry.itemId, { ...merged, changes: { ...merged.changes, ...entry.changes } })
      else entries.set(entry.itemId, entry)
    }
    for (const entry of entries.values()) {
      const item = matchItem(entry)
      if (!item) {
        unmatched.push({ itemId: entry.itemId, name: entry.name, orderId: order.id })
        continue
      }
      let group = groups.get(item.id)
      if (!group) {
        group = { item, orderIds: [], sources: [] }
        groups.set(item.id, group)
      }
      if (!group.orderIds.includes(order.id)) group.orderIds.push(order.id)
      group.sources.push({ orderId: order.id, point: order.point, at, changes: { ...entry.changes } })
    }
  }

  const auto: IngestSummary['auto'] = []
  const opened: IngestSummary['opened'] = []
  const updated: IngestSummary['updated'] = []

  for (const group of groups.values()) {
    const { item, orderIds, sources } = group
    const taskIndex = reviews.findIndex(task => task.itemId === item.id && task.status === 'pending')
    const existing = taskIndex >= 0 ? reviews[taskIndex] : undefined
    // 已有核对任务：在任务累积来源上继续；否则把此前已自动合并的轨迹一并纳入裁决，
    // 保证两张收件点更改单无论一次选入还是分两次导入，合并结论一致。
    const priorSources = existing ? existing.sources : (trails[item.id] ?? [])
    const allSources = [...priorSources, ...sources]
    const plan = planFabric(item, allSources, existing?.draft)

    if (existing) {
      // 核对任务只能由核对人确认后关闭；新改动到达时保留已填选择并重新计算问题
      const latestSource = sources.at(-1)!
      const notice = noticeFor({ id: latestSource.orderId, point: latestSource.point }, at)
      reviews[taskIndex] = {
        ...existing,
        issues: plan.issues,
        touched: plan.touched,
        draft: plan.draft,
        sources: allSources,
        updatedAt: at,
        notices: [...existing.notices, notice],
      }
      updated.push({ itemId: item.id, name: item.name, notice })
      continue
    }

    if (plan.issues.length === 0) {
      const patch: Record<string, InputValue> = {}
      for (const key of plan.touched) patch[key] = plan.draft[key]
      const mergedValues = { ...item.values, ...patch }
      const invalid = validateFields(fields, mergedValues) || temperatureRuleError(mergedValues)
      if (!invalid) {
        item.values = mergedValues
        trails[item.id] = allSources
        auto.push({ itemId: item.id, name: item.name, fields: plan.touched.map(fieldLabel), orderIds })
        continue
      }
      // 理论上补丁已逐条校验；合并后仍不合规时转入人工，而不是静默写入
      plan.issues.push({ kind: 'rule', title: '合并结果不符合洗标规则', detail: invalid })
    }

    const task: ReviewTask = {
      id: `review:${item.id}`,
      itemId: item.id,
      itemName: item.name,
      status: 'pending',
      createdAt: at,
      updatedAt: at,
      issues: plan.issues,
      touched: plan.touched,
      draft: plan.draft,
      sources: allSources,
      notices: [],
    }
    reviews.push(task)
    opened.push({ itemId: item.id, name: item.name, reasons: summarizeIssues(plan.issues) })
  }

  const reviewItemIds = new Set([...opened.map(outcome => outcome.itemId), ...updated.map(outcome => outcome.itemId)])
  const ledger: OrderLedgerEntry[] = fresh.map(order => ({
    id: order.id,
    point: order.point,
    exportedAt: order.exportedAt,
    importedAt: at,
    fileName: fileNames[order.id],
    entries: order.entries.length,
    auto: auto.filter(outcome => outcome.orderIds.includes(order.id)).length,
    review: [...reviewItemIds].filter(itemId => groups.get(itemId)?.orderIds.includes(order.id)).length,
  }))

  const next: State = { ...state, items, reviews, trails, orders: [...ledger, ...state.orders] }
  return {
    state: next,
    summary: { imported: fresh.length, duplicateIds, auto, opened, updated, unmatched, ledger },
  }
}

/** 核对完成：把工作表中确认的选择应用到新洗标，并关闭任务；该织物的合并轨迹清零，新洗标成为基线 */
export function resolveReview(state: State, taskId: string, at: string): { state: State; error: string } {
  const task = state.reviews.find(row => row.id === taskId)
  if (!task || task.status !== 'pending') return { state, error: '这份核对任务已经处理，请勿重复提交。' }
  const item = state.items.find(row => row.id === task.itemId)
  if (!item) return { state, error: '对应的归还织物记录已不存在。' }
  const mergedValues = { ...item.values, ...task.draft }
  const error = validateFields(fields, mergedValues) || temperatureRuleError(mergedValues)
  if (error) return { state, error: error + ' 修正后再确认。' }

  const trails = { ...(state.trails ?? {}) }
  delete trails[task.itemId]
  const next: State = {
    ...state,
    trails,
    items: state.items.map(row => row.id === item.id ? { ...row, values: mergedValues } : row),
    reviews: state.reviews.map(row => row.id === task.id
      ? { ...row, status: 'resolved' as const, resolvedAt: at, resolution: { ...task.draft }, updatedAt: at, notices: [] }
      : row),
  }
  return { state: next, error: '' }
}

/** 核对人在工作表中填写/修改一个选择（即时持久化，新改动到达时不会被覆盖） */
export function updateReviewDraft(state: State, taskId: string, field: string, value: InputValue): State {
  return {
    ...state,
    reviews: state.reviews.map(task => task.id === taskId && task.status === 'pending'
      ? { ...task, draft: { ...task.draft, [field]: value }, updatedAt: new Date().toISOString() }
      : task),
  }
}

export function pendingReviewIds(state: State): Set<string> {
  return new Set(state.reviews.filter(task => task.status === 'pending').map(task => task.itemId))
}

function iso(offsetMinutes: number, hour: number, minute: number): string {
  const base = new Date('2026-12-03T00:00:00+08:00')
  base.setHours(hour, minute, 0, 0)
  base.setMinutes(base.getMinutes() + offsetMinutes)
  return base.toISOString()
}

/**
 * 演示用的两份更改单：模拟 08:40 收件后两处收件点断网各自改洗标。
 * 覆盖：不同项且合规→自动合并；同项不同值→核对；合并后水温倒置→核对；
 * 以及同值收敛等情形。单号固定，重复导入会被台账去重。
 */
export const demoChangeOrders: ChangeOrder[] = [
  {
    kind: CHANGE_ORDER_KIND,
    format: CHANGE_ORDER_FORMAT,
    id: 'CO-20261203-EAST-01',
    point: receivingPoints[0].name,
    exportedAt: iso(0, 8, 52),
    operator: '东街收件员',
    entries: [
      // T11 改最强洗法（与西站改的干燥方式是不同项，合并合规 → 自动合并）
      { itemId: 'T11', name: '燕麦色靠椅罩', changes: { wash: '柔和机洗' } },
      // T12 把最低水温调到 25°C（与西站调上限 35°C 合起来仍相容 → 自动合并）
      { itemId: 'T12', name: '月白网眼纱帘', changes: { minWater: 25 } },
      // T13 最低水温提到 35°C；西站随后把上限压到 30°C，合并后倒置 → 人工核对
      { itemId: 'T13', name: '栗褐麻桌条', changes: { minWater: 35 } },
      // T14 同一项「本批最低水温」填 30°C，与西站的 35°C 冲突 → 人工核对
      { itemId: 'T14', name: '石板灰棉罩', changes: { minWater: 30 } },
      // T15 洗档改很柔，与西站的标准机洗同项不同值 → 人工核对
      { itemId: 'T15', name: '靛布点位旗', changes: { wash: '很柔机洗' } },
    ],
  },
  {
    kind: CHANGE_ORDER_KIND,
    format: CHANGE_ORDER_FORMAT,
    id: 'CO-20261203-WEST-01',
    point: receivingPoints[1].name,
    exportedAt: iso(0, 1, 9),
    operator: '西站收件员',
    entries: [
      // 与东街改的 wash 不同项
      { itemId: 'T11', name: '燕麦色靠椅罩', changes: { dry: '仅悬挂' } },
      // 与东街改的 minWater 不同项，合并区间 [25,35] 合规
      { itemId: 'T12', name: '月白网眼纱帘', changes: { maxWater: 35 } },
      // 上限压到 30，与东街的最低 35 形成 min>max
      { itemId: 'T13', name: '栗褐麻桌条', changes: { maxWater: 30 } },
      // 同一项不同值
      { itemId: 'T14', name: '石板灰棉罩', changes: { minWater: 35 } },
      // 同一项不同值
      { itemId: 'T15', name: '靛布点位旗', changes: { wash: '标准机洗' } },
      // T10 两处都确认最低水温 40°C（同值收敛，且只此一单涉及）→ 自动合并
      { itemId: 'T10', name: '米白棉桌布', changes: { minWater: 40 } },
    ],
  },
]
