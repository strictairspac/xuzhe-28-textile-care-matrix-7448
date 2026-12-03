import type { ChangeOrder, Handoff, Snapshot } from './types'
import { meta } from './workspace'

export function downloadJson(filename: string, payload: unknown) {
  const text = JSON.stringify(payload, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), {
    href: url,
    download: filename,
  })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportHandoff(run: Snapshot, handoff?: Handoff) {
  downloadJson(meta.slug + '-' + run.id.slice(0, 8) + '.json', { workspace: meta.title, run, handoff: handoff ?? null })
}

/** 收件点导出更改单：与导入端 parseChangeOrders 的文档契约一致 */
export function exportChangeOrder(order: ChangeOrder) {
  downloadJson(meta.slug + '-更改单-' + order.id + '.json', order)
}
