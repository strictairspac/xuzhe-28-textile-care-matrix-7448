import { useRef, useState } from 'react'
import { demoChangeOrders } from '../domain/changes'
import { exportChangeOrder } from '../core/exports'
import { readChangeOrderFiles } from '../core/changeImport'
import { rowTime } from '../core/workspace'
import type { ChangeOrder, IngestSummary } from '../core/types'
import { useWorkspace, workspace } from '../store'
import { Button, StatusPill } from '../library'
import ReviewDialog from './ReviewDialog'

type LastBatch = { orders: ChangeOrder[]; fileNames: Record<string, string>; label: string }

function ReportCard({ summary }: { summary: IngestSummary }) {
  const hasContent = summary.auto.length || summary.opened.length || summary.updated.length || summary.unmatched.length || summary.duplicateIds.length
  if (!hasContent) return null
  return <div className="merge-report" data-testid="merge-report">
    <div className="merge-report-head">
      <strong>本次合并结果</strong>
      <StatusPill tone={summary.opened.length || summary.updated.length ? 'warn' : 'good'}>
        已入账 {summary.imported} 张{summary.duplicateIds.length ? ` · 重复跳过 ${summary.duplicateIds.length} 张` : ''}
      </StatusPill>
    </div>
    <ul>
      {summary.auto.map(outcome => <li key={'auto-' + outcome.itemId} className="report-line good">
        <span className="report-tag">自动合并</span>
        <span><strong>{outcome.name}</strong>（{outcome.itemId}）已合并：{outcome.fields.join('、')}，合并后符合洗标规则。</span>
      </li>)}
      {summary.opened.map(outcome => <li key={'open-' + outcome.itemId} className="report-line warn">
        <span className="report-tag">转人工核对</span>
        <span><strong>{outcome.name}</strong>（{outcome.itemId}）：{outcome.reasons.join('；')}。</span>
      </li>)}
      {summary.updated.map(outcome => <li key={'upd-' + outcome.itemId} className="report-line warn">
        <span className="report-tag">核对任务更新</span>
        <span><strong>{outcome.name}</strong>（{outcome.itemId}）收到新改动，已保留已填选择。</span>
      </li>)}
      {summary.unmatched.map(outcome => <li key={'un-' + outcome.orderId + outcome.itemId} className="report-line neutral">
        <span className="report-tag">未匹配</span>
        <span>更改单 {outcome.orderId} 中的织物 {outcome.name ? `${outcome.name}（` : ''}{outcome.itemId}{outcome.name ? '）' : ''} 在本页记录中找不到，未入账。</span>
      </li>)}
      {summary.duplicateIds.map(id => <li key={'dup-' + id} className="report-line neutral">
        <span className="report-tag">重复更改单</span>
        <span>{id} 已入账，重试或重复导入不会再次入账。</span>
      </li>)}
    </ul>
  </div>
}

export default function ChangeOrderPanel() {
  const { orders, reviews, role } = useWorkspace()
  const fileInput = useRef<HTMLInputElement>(null)
  const [reports, setReports] = useState<IngestSummary[]>([])
  const [error, setError] = useState('')
  const [lastBatch, setLastBatch] = useState<LastBatch>()
  const [openTaskId, setOpenTaskId] = useState<string>()
  const canMerge = role !== 'reader'
  const pending = reviews.filter(task => task.status === 'pending')
  const resolved = reviews.filter(task => task.status === 'resolved').slice(0, 4)
  const openTask = openTaskId ? reviews.find(task => task.id === openTaskId) : undefined

  function ingestBatch(ordersToIngest: ChangeOrder[], fileNames: Record<string, string> = {}, label = '') {
    const result = workspace.ingestOrders(ordersToIngest, fileNames)
    if (result.error) {
      setError(result.error)
      setLastBatch({ orders: ordersToIngest, fileNames, label })
      return { error: result.error }
    }
    setError('')
    setLastBatch(undefined)
    if (result.summary) setReports(previous => [result.summary!, ...previous].slice(0, 4))
    return { error: '', summary: result.summary }
  }

  async function handleFiles(files: FileList | null) {
    if (!files || !files.length) return
    setError('')
    try {
      const { orders: parsed, fileNames } = await readChangeOrderFiles(Array.from(files))
      ingestBatch(parsed, fileNames, Array.from(files).map(file => file.name).join('、'))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '更改单读取失败。')
    } finally {
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  function loadDemo() {
    setError('')
    ingestBatch(demoChangeOrders, {}, '两处收件点演示更改单')
  }

  return <section className="panel change-panel" data-testid="change-panel" aria-labelledby="change-panel-heading">
    <div className="change-panel-head">
      <div>
        <h2 id="change-panel-heading">更改单合并 · 两处收件点离线改标</h2>
        <p>两处收件点断网期间各自修改洗标，导出更改单（JSON）后带回本页合并。同件织物改的是不同项、合并后仍符合洗标规则的自动合并；同一项填了不同值，或合并后最低水温高过上限的，转人工核对。</p>
      </div>
      <span data-testid="review-count"><StatusPill tone={pending.length ? 'warn' : 'good'}>{pending.length} 件待核对</StatusPill></span>
    </div>
    <div className="actions change-toolbar">
      <Button primary onClick={() => fileInput.current?.click()} disabled={!canMerge} data-testid="import-change-button">导入更改单</Button>
      <Button onClick={loadDemo} disabled={!canMerge} data-testid="load-demo-orders">载入两处演示更改单</Button>
      <Button onClick={() => exportChangeOrder(demoChangeOrders[0])}>导出东街更改单</Button>
      <Button onClick={() => exportChangeOrder(demoChangeOrders[1])}>导出西站更改单</Button>
      <input ref={fileInput} type="file" accept=".json,application/json" multiple hidden
        onChange={event => void handleFiles(event.target.files)} data-testid="change-order-input" />
    </div>
    {role === 'reader' && <p className="feedback">访客身份不能导入或核对更改单。</p>}
    {error && <p className="feedback" role="alert" data-testid="import-error">
      {error}
      {lastBatch && canMerge && <Button className="retry-button" onClick={() => ingestBatch(lastBatch.orders, lastBatch.fileNames, lastBatch.label)}>重试导入{lastBatch.label ? `（${lastBatch.label}）` : ''}</Button>}
    </p>}

    {reports.map((summary, index) => <ReportCard key={`${summary.ledger[0]?.importedAt ?? index}-${index}`} summary={summary} />)}

    <div className="change-grid">
      <div className="change-column">
        <h3>人工核对队列</h3>
        {pending.length === 0 && <div className="empty">暂无待核对织物。导入更改单后，存在同项不同值或水温区间冲突的织物会出现在这里。</div>}
        <ul className="review-queue">
          {pending.map(task => <li className="review-card" key={task.id} data-testid={`review-card-${task.itemId}`}>
            <div className="review-card-head">
              <strong>{task.itemName}</strong>
              <StatusPill tone="warn">待核对</StatusPill>
            </div>
            <small>{task.itemId} · 来自 {task.sources.length} 张更改单{task.notices.length ? ` · ${task.notices.length} 条新改动提醒` : ''}</small>
            <ul className="review-reasons">
              {task.issues.map((issue, index) => <li key={index}>
                {issue.kind === 'field'
                  ? `同项不同值：${issue.label}（${issue.candidates.map(candidate => String(candidate.value)).join(' / ')}）`
                  : issue.title + '：' + issue.detail}
              </li>)}
              {task.issues.length === 0 && <li>工作表中的选择已调整，请确认应用新洗标。</li>}
            </ul>
            <div className="actions">
              <Button className="small-button" onClick={() => setOpenTaskId(task.id)} data-testid={`open-review-${task.itemId}`}>人工核对</Button>
            </div>
          </li>)}
        </ul>
        {resolved.length > 0 && <div className="resolved-list">
          <h4>最近已核对</h4>
          <ul>{resolved.map(task => <li key={task.id}><StatusPill tone="good">已核对</StatusPill>
            <span>{task.itemName}</span><small>{task.resolvedAt ? rowTime(task.resolvedAt) : ''}</small></li>)}</ul>
        </div>}
      </div>

      <div className="change-column">
        <h3>更改单台账（入账去重）</h3>
        {orders.length === 0 && <div className="empty">还没有导入更改单。导出的 JSON 更改单导入后会登记单号；保存中断后重试同一文件，同一张更改单不会重复入账。</div>}
        <ul className="ledger-list">
          {orders.map(entry => <li key={entry.id} data-testid={`ledger-${entry.id}`}>
            <div className="ledger-head"><strong>{entry.point}</strong><code>{entry.id}</code></div>
            <small>导出 {rowTime(entry.exportedAt)} · 入账 {rowTime(entry.importedAt)}{entry.fileName ? ` · ${entry.fileName}` : ''}</small>
            <div className="ledger-counts">
              <StatusPill tone="good">自动合并 {entry.auto}</StatusPill>
              <StatusPill tone="warn">转人工 {entry.review}</StatusPill>
              <StatusPill tone="neutral">{entry.entries} 条改动</StatusPill>
            </div>
          </li>)}
        </ul>
      </div>
    </div>

    {openTask && <ReviewDialog taskId={openTask.id} onClose={() => setOpenTaskId(undefined)} onIngest={ingestBatch} />}
  </section>
}
