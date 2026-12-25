import { Link } from 'react-router-dom'
import type { ResolutionPlan } from '../../domain/dependencies'
import type { Resolution } from '../../domain/types'

export function DependencyStatus({ plan }: { plan: ResolutionPlan }) {
  const labels = { ready: 'Ready', blocked: 'Blocked', complete: 'Completed' }
  return <span className={'dependency-status ' + plan.readiness}>{labels[plan.readiness]}</span>
}

export function DependencyPlan({ resolution, plan, resolutions }: {
  resolution: Resolution; plan: ResolutionPlan; resolutions: Resolution[]
}) {
  const byId = new Map(resolutions.map(r => [r.id, r]))
  const title = (id: string) => byId.get(id)?.title ?? id
  const daysLabel = (days: number) => days + (days === 1 ? ' day' : ' days')
  const message = {
    complete: 'This resolution is complete.',
    estimated: '',
    'missing-estimate': 'Add remaining-duration estimates for this goal and each unfinished prerequisite.',
    unavailable: 'An archived, unfinished goal prevents a completion estimate.',
    'out-of-range': 'The estimate exceeds the supported calendar range.',
  }[plan.projection]
  return <section className="content-section dependency-panel" aria-label="Dependency plan">
    <div className="dependency-heading">
      <h2 className="section-title">Dependency plan</h2>
      <DependencyStatus plan={plan} />
    </div>
    <div className="dependency-prerequisites">
      <p className="field-label">Prerequisites</p>
      {resolution.prerequisiteIds?.length ? <ul>{resolution.prerequisiteIds.map(id => <li key={id}>
        <Link className="text-link" to={'/resolutions/' + id}>{title(id)}</Link>
        <span className="panel-kicker">{plan.blockers.includes(id) ? 'Incomplete' : 'Complete'}</span>
      </li>)}</ul> : <p className="text-muted">No prerequisites selected.</p>}
    </div>
    {plan.readiness === 'blocked' && plan.blockers.length > 0 &&
      <p className="dependency-blocker">Waiting for {plan.blockers.map(title).join(', ')}.</p>}
    {plan.projection === 'estimated' ? <>
      <dl className="dependency-metrics">
        <div><dt>Earliest start</dt><dd><time dateTime={plan.earliestStart}>{plan.earliestStart}</time></dd></div>
        <div><dt>Estimated finish</dt><dd><time dateTime={plan.earliestFinish}>{plan.earliestFinish}</time></dd></div>
        <div><dt>Deadline feasibility</dt><dd className={plan.slackDays !== undefined && plan.slackDays < 0 ? 'dependency-late' : ''}>
          {plan.slackDays === undefined ? 'No deadline' : plan.slackDays < 0 ? daysLabel(Math.abs(plan.slackDays)) + ' late' :
            plan.slackDays === 0 ? 'On deadline' : daysLabel(plan.slackDays) + ' to spare'}
        </dd></div>
      </dl>
      <p className="field-label mt-3">Critical path</p>
      <ol className="dependency-path" aria-label="Critical path">{plan.criticalPath.map(id => <li key={id}>
        {id === resolution.id ? <strong>{title(id)}</strong> : <Link className="text-link" to={'/resolutions/' + id}>{title(id)}</Link>}
      </li>)}</ol>
      <p className="text-muted text-xs mt-2">Estimates use remaining calendar days and assume independent resolutions can run in parallel.</p>
    </> : <p className="text-muted mt-3">{message}</p>}
  </section>
}
