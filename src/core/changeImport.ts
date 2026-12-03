import { parseChangeOrders } from '../domain/changes'
import type { ChangeOrder } from './types'

/** 读取用户选择的更改单文件并解析为更改单列表（支持多文件与打包文档） */
export async function readChangeOrderFiles(files: Iterable<File>): Promise<{ orders: ChangeOrder[]; fileNames: Record<string, string> }> {
  const orders: ChangeOrder[] = []
  const fileNames: Record<string, string> = {}
  for (const file of files) {
    const text = await file.text()
    const parsed = parseChangeOrders(text)
    for (const order of parsed) {
      orders.push(order)
      if (!fileNames[order.id]) fileNames[order.id] = file.name
    }
  }
  return { orders, fileNames }
}
