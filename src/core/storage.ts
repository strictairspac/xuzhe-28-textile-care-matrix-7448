import { meta } from './workspace'
import type { State } from './types'

const key = meta.slug + ':workspace:v1'

export function readState(): State | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!data || !Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) return
    if (!['operator', 'reviewer', 'reader'].includes(data.role)) return
    // 新版本新增的更改单台账与核对队列：旧快照缺省时补空数组，保留已有记录
    return {
      items: data.items,
      runs: data.runs,
      handoffs: data.handoffs,
      role: data.role,
      orders: Array.isArray(data.orders) ? data.orders : [],
      reviews: Array.isArray(data.reviews) ? data.reviews : [],
      trails: data.trails && typeof data.trails === 'object' ? data.trails : {},
    }
  } catch {
    return undefined
  }
}

export function writeState(state: State) {
  try {
    localStorage.setItem(key, JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}
