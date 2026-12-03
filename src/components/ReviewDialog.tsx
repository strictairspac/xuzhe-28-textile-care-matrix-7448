import { useEffect, useRef, useState } from 'react'
import { fields } from '../domain/records'
import { sameValue } from '../domain/changes'
import { readChangeOrderFiles } from '../core/changeImport'
import type { ChangeOrder, IngestSummary, ReviewTask } from '../core/types'
import { Button, StatusPill } from '../library'
import FieldInput from './FieldInput'
import { useWorkspace, workspace } from '../store'

type IngestHandler = (orders: ChangeOrder[], fileNames?: Record<string, string>) => { error: string; summary?: IngestSummary }

type Props = { taskId: string; onClose: () => void; onIngest: IngestHandler }

function formatValue(key: string, value: unknown): string {
  const field = fields.find(item => item.key === key)
  if (field?.type === 'number' && typeof value === 'number') return `${value}${field.unit ? ' ' + field.unit : ''}`
  return String(value)
}

export default function ReviewDialog({ taskId, onClose, onIngest }: Props) {
  const { reviews, role } = useWorkspace()
  const task = reviews.find(row => row.id === taskId) as ReviewTask | undefined
  const dialog = useRef<HTMLDivElement>(null)
  const newFileInput = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [importNote, setImportNote] = useState('')
  const [importError, setImportError] = useState('')
  const canEdit = role !== 'reader'

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    dialog.current?.querySelector<HTMLElement>('button')?.focus()
    return () => previous?.focus()
  }, [])

  if (!task) return null

  async function handleNewFiles(files: FileList | null) {
    if (!files || !files.length) return
    setImportError('')
    setImportNote('')
    try {
      const { orders, fileNames } = await readChangeOrderFiles(Array.from(files))
      const result = onIngest(orders, fileNames)
      if (result.error) {
        setImportError(result.error)
      } else {
        const summary = result.summary
        const duplicated = summary?.duplicateIds.length ?? 0
        setImportNote(`新改动已并入这件织物的核对：已保留你已填的选择，请按最新改动再确认。${duplicated ? `重复单号 ${duplicated} 张已跳过。` : ''}`)
      }
    } catch (caught) {
      setImportError(caught instanceof Error ? caught.message : '更改单读取失败。')
    } finally {
      if (newFileInput.current) newFileInput.current.value = ''
    }
  }

  function confirm() {
    const message = workspace.resolveReview(taskId)
    if (message) {
      setError(message)
      return
    }
    onClose()
  }

  const fieldIssues = task.issues.filter(issue => issue.kind === 'field')
  const ruleIssues = task.issues.filter(issue => issue.kind === 'rule')

  return <div className="edit-layer" onKeyDown={event => { if (event.key === 'Escape') onClose() }}>
    <section className="edit-sheet review-sheet" role="dialog" aria-modal="true" aria-labelledby="review-heading" ref={dialog} data-testid="review-dialog">
      <div className="editor-title">
        <h2 id="review-heading">人工核对 · {task.itemName}</h2>
        <Button onClick={onClose}>关闭</Button>
      </div>
      <p className="review-sub">这件织物的更改单合并存在需要人工确认的内容。已填的选择会即时保存；核对期间又收到改动时，选择保持不变并按新改动重新确认。</p>

      {task.notices.map((notice, index) => (
        <p className="notice-banner warn" key={index} role="status">{notice}</p>
      ))}
      {importNote && <p className="notice-banner good" role="status">{importNote}</p>}
      {importError && <p className="feedback" role="alert">{importError}</p>}

      <div className="review-sources">
        <h3>更改来源（{task.sources.length}）</h3>
        <ul className="source-list">
          {task.sources.map(source => <li key={source.orderId + source.at}>
            <strong>{source.point}</strong>
            <code>{source.orderId}</code>
            <span>{Object.entries(source.changes).map(([key, value]) => `${fields.find(f => f.key === key)?.label ?? key}=${formatValue(key, value)}`).join('；')}</span>
          </li>)}
        </ul>
      </div>

      {ruleIssues.map((issue, index) => (
        <div className="notice-banner warn" key={`rule-${index}`} data-testid="review-rule">
          <strong>{issue.title}</strong>
          <span>{issue.detail}</span>
        </div>
      ))}

      {fieldIssues.map(issue => issue.kind === 'field' && (
        <fieldset className="conflict-block" key={issue.field} data-testid={`conflict-${issue.field}`}>
          <legend>{issue.label} · 同一项收到不同填写值</legend>
          <div className="conflict-options">
            {issue.candidates.map((candidate, index) => {
              const checked = sameValue(task.draft[issue.field], candidate.value)
              return <label className={'conflict-option' + (checked ? ' selected' : '')} key={index}>
                <input type="radio" name={`review-choice-${issue.field}`} checked={checked} disabled={!canEdit}
                  onChange={() => { setError(''); workspace.setReviewDraft(task.id, issue.field, candidate.value) }} />
                <span className="conflict-value">{formatValue(issue.field, candidate.value)}</span>
                <small>{candidate.source} · {candidate.orderId}</small>
              </label>
            })}
          </div>
        </fieldset>
      ))}

      <div className="review-worksheet">
        <h3>确认后的新洗标</h3>
        <div className="form-grid compact">
          {task.touched.map(key => {
            const field = fields.find(item => item.key === key)!
            return <FieldInput key={key} field={field} value={task.draft[key] ?? ''}
              onValue={value => { setError(''); workspace.setReviewDraft(task.id, key, value) }} />
          })}
        </div>
      </div>

      <div className="review-incoming">
        <Button onClick={() => newFileInput.current?.click()} disabled={!canEdit}>核对中导入新更改单</Button>
        <input ref={newFileInput} type="file" accept=".json,application/json" multiple hidden
          onChange={event => void handleNewFiles(event.target.files)} data-testid="review-new-order-input" />
        <small>支持选择收件点新导出的 JSON；同单号不会重复入账。</small>
      </div>

      {error && <p role="alert" className="feedback">{error}</p>}
      {!canEdit && <p className="feedback">访客身份仅可查看核对内容，请切换录入员或复核员处理。</p>}
      <div className="actions action-row review-footer">
        <Button primary type="button" disabled={!canEdit} onClick={confirm} data-testid="review-confirm">确认核对，应用新洗标</Button>
        <StatusPill tone="warn">待核对</StatusPill>
      </div>
    </section>
  </div>
}
