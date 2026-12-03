import { useState } from 'react'
import { Link } from 'react-router-dom'
import { meta } from '../core/workspace'
import { controls, scenarios } from '../domain/controls'
import { useWorkspace, workspace } from '../store'
import { Button } from '../library'
import FieldInput from '../components/FieldInput'
import ResultPanel from '../components/ResultPanel'
import ScenarioPicker from '../components/ScenarioPicker'
import SectionHead from '../components/SectionHead'

export default function Workbench() {
  const { items, role, runs, reviews } = useWorkspace()
  const [scenarioIndex, setScenario] = useState(0)
  const [values, setValues] = useState({ ...scenarios[0].values })
  const [excluded, setExcluded] = useState<string[]>([])
  const [error, setError] = useState('')
  const run = runs[0]
  const pendingTasks = reviews.filter(task => task.status === 'pending')
  const pendingIds = new Set(pendingTasks.map(task => task.itemId))
  function choose(index: number) {
    setScenario(index)
    setValues({ ...scenarios[index].values })
    setError('')
  }
  function toggle(id: string) {
    setExcluded(excluded.includes(id) ? excluded.filter(value => value !== id) : [...excluded, id])
  }
  return <main>
    <SectionHead title={meta.modules[2]} hint="选择方案与输入记录，生成可以复核的结果。" />
    {pendingTasks.length > 0 && <div className="review-banner" role="status" data-testid="workbench-review-banner">
      <strong>{pendingTasks.length} 件织物的更改单仍在人工核对。</strong>
      <span>本次试算中这些织物将转人工，其余织物照常合批；核对完成后按新洗标重新排批。</span>
      <Link className="app-link" to="/records">前往{meta.modules[1]}核对 →</Link>
    </div>}
    <div className="work-grid">
      <form className="panel" noValidate onSubmit={event => {
        event.preventDefault()
        setError(workspace.run(values, scenarios[scenarioIndex].name, items.filter(item => !excluded.includes(item.id)).map(item => item.id)))
      }}>
        <h2>演算方案</h2><ScenarioPicker active={scenarioIndex} onChoose={choose} />
        <div className="form-grid compact">
          {controls.map(field => <FieldInput key={field.key} field={field} value={values[field.key] ?? ''}
            onValue={value => setValues({ ...values, [field.key]: value })} />)}
        </div>
        <fieldset className="checklist"><legend>输入记录</legend>
          {items.map(item => <label key={item.id}>
            <input type="checkbox" checked={!excluded.includes(item.id)} onChange={() => toggle(item.id)} />
            <span>{item.name}</span>
            {pendingIds.has(item.id) && <span className="pill warn checklist-pill" data-testid={`pending-item-${item.id}`}>待核对 · 试算转人工</span>}
          </label>)}
        </fieldset>
        <div className="actions"><Button primary type="submit" disabled={role === 'reader'}>{meta.action}</Button>
          {run && <Link className="app-link" to="/handoff">转到{meta.modules[3]}</Link>}
        </div>
        {error && <p className="feedback" role="alert">{error}</p>}
      </form>
      {run ? <ResultPanel result={run.result} /> : <section className="panel"><h2>等待演算</h2><p>{meta.method}</p></section>}
    </div>
  </main>
}
