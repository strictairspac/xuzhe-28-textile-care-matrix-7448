import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { ingestChangeOrders, pendingReviewIds, resolveReview, updateReviewDraft } from '../domain/changes'
import { readState, writeState } from './storage'
import { evaluate } from '../domain/analysis'
import { validateFields } from './validation'
import type { ChangeOrder, IngestSummary, InputValue, Item, Parameters, Role, Snapshot, State } from './types'

export function createWorkspace() {
  let current: State = readState() ?? {
    items: structuredClone(seedRecords),
    runs: [],
    handoffs: [],
    role: 'operator',
    orders: [],
    reviews: [],
    trails: {},
  }
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    /**
     * 入账一批更改单。合并裁决在纯领域函数中完成；整批一次提交到浏览器存储，
     * 失败时内存状态不变，调用方可持原文件重试；单号台账保证重试不重复入账。
     */
    ingestOrders(orders: ChangeOrder[], fileNames: Record<string, string> = {}): { error: string; summary?: IngestSummary } {
      if (current.role === 'reader') return { error: '访客仅可查看，不能合并更改单。' }
      if (!orders.length) return { error: '没有可导入的更改单。' }
      const at = new Date().toISOString()
      const { state: next, summary } = ingestChangeOrders(current, orders, at, fileNames)
      const error = commit(next)
      return error ? { error } : { error: '', summary }
    },
    /** 核对工作表中填写选择；即时保存，新改动到达时这些选择由合并逻辑保留 */
    setReviewDraft(taskId: string, field: string, value: InputValue) {
      if (current.role === 'reader') return '访客仅可查看核对内容。'
      return commit(updateReviewDraft(current, taskId, field, value))
    },
    /** 人工核对完成：按已填选择更新这件织物的新洗标，之后试算即按新洗标排批 */
    resolveReview(taskId: string) {
      if (current.role === 'reader') return '访客仅可查看核对内容。'
      const { state: next, error } = resolveReview(current, taskId, new Date().toISOString())
      if (error) return error
      return commit(next)
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: items.map(item => item.name + ' · ' + item.id),
          // 待核对织物强制转人工，其余照常合批
          result: evaluate(items, parameters, pendingReviewIds(current)),
        }
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
  }
}

export const workspace = createWorkspace()
