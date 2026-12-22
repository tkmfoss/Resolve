import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { repository } from '../../data/repository'
import type { Resolution, ResolutionDraft, ProgressEntry } from '../../domain/types'
import { ResolutionForm } from './ResolutionForm'
import { resolutionProgress, displayProgress } from '../../domain/progress'
import { ProgressBar } from '../../components/ProgressBar'
import { ErrorMessage } from '../../components/ErrorMessage'

export function ResolutionsPage() {
  const navigate = useNavigate()
  const { id } = useParams()
  const isForm = location.hash.includes('/new') || location.hash.includes('/edit')
  const [resolutions, setResolutions] = useState<Resolution[]>([])
  const [entries, setEntries] = useState<ProgressEntry[]>([])
  const [showArchived, setShowArchived] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('All')
  const [error, setError] = useState('')

  async function refresh() {
    const [r, e] = await Promise.all([repository.resolutions(), repository.entries()])
    setResolutions(r)
    setEntries(e)
  }

  useEffect(() => {
    void refresh().catch(() => setError('Could not load resolutions from local storage.'))
  }, [])

  const current = resolutions.find(r => r.id === id)
  if (isForm) {
    return (
      <section>
        <Link to="/resolutions" className="text-sm underline">← Resolutions</Link>
        <h1 className="page-title">{id ? 'Edit resolution' : 'New resolution'}</h1>
        {current ? (
          <ResolutionForm
            initial={current}
            resolutions={resolutions}
            onCancel={() => navigate('/resolutions')}
            onSave={async draft => {
              await repository.saveResolution(draft, id, current)
              navigate(`/resolutions/${id}`)
            }}
          />
        ) : id ? (
          <ErrorMessage>Resolution not found.</ErrorMessage>
        ) : (
          <ResolutionForm
            resolutions={resolutions}
            onCancel={() => navigate('/resolutions')}
            onSave={async (draft: ResolutionDraft) => {
              const newId = await repository.saveResolution(draft)
              navigate(`/resolutions/${newId}`)
            }}
          />
        )}
      </section>
    )
  }

  const categories = Array.from(
    new Map(
      resolutions
        .map(r => r.category?.trim() ?? '')
        .filter(Boolean)
        .map(c => [c.toLowerCase(), c])
    ).values()
  )

  const normalizedSearch = searchQuery.trim().toLowerCase()
  const normalizedCategory = selectedCategory.trim().toLowerCase()

  const visible = resolutions.filter(r => {
    const matchesArchive = showArchived ? Boolean(r.archived) : !r.archived
    const itemCategory = (r.category ?? '').trim().toLowerCase()
    const matchesCategory =
      selectedCategory === 'All' || itemCategory === normalizedCategory
    const matchesSearch =
      !normalizedSearch || (r.title ?? '').toLowerCase().includes(normalizedSearch)

    return matchesArchive && matchesCategory && matchesSearch
  })

  return (
    <section>
      <div className="page-heading-row">
        <div className="page-heading-copy">
          <h1 className="page-title">Resolutions</h1>
          <p>Outcomes you want to make measurable.</p>
        </div>
        <Link className="button-primary" to="/resolutions/new">＋ New resolution</Link>
      </div>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <div className="filter-row">
        <div className="tabs">
          <button
            className={`tab${!showArchived ? ' active' : ''}`}
            onClick={() => setShowArchived(false)}
          >
            Active
          </button>
          <button
            className={`tab${showArchived ? ' active' : ''}`}
            onClick={() => setShowArchived(true)}
          >
            Archived
          </button>
        </div>
        <div className="filter-controls">
          <input
            type="search"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search resolutions..."
            aria-label="Search resolutions"
          />
          <select
            value={selectedCategory}
            onChange={e => setSelectedCategory(e.target.value)}
            aria-label="Filter by category"
          >
            <option value="All">All categories</option>
            {categories.map(category => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
        </div>
        <span className="panel-kicker">
          {visible.length} {visible.length === 1 ? 'resolution' : 'resolutions'}
        </span>
      </div>
      {visible.length === 0 ? (
        <p className="list-empty">
          {showArchived
            ? 'No archived resolutions.'
            : 'No resolutions yet. Add one to give your progress a clear target.'}
        </p>
      ) : (
        <ul className="record-list">
          {visible.map(r => {
            const total = resolutionProgress(r, entries.filter(e => e.resolutionId === r.id))
            const pct = r.target > 0 ? (total / r.target) * 100 : 0
            return (
              <li key={r.id} className="record-card">
                <div className="record-card-main">
                  <div className="record-title-line">
                    <Link className="record-title" to={`/resolutions/${r.id}`}>
                      {r.title}
                    </Link>
                    {r.category && <span className="record-category">{r.category}</span>}
                  </div>
                  <p className="record-meta">
                    {displayProgress(total)} of {r.target} {r.unit}
                  </p>
                  <ProgressBar percent={pct} label={`${r.title} progress`} />
                </div>
                <div className="record-actions">
                  <button
                    className="text-action"
                    onClick={async () => {
                      try {
                        await repository.archiveResolution(r.id, !r.archived)
                        await refresh()
                      } catch {
                        setError('Could not update archive status.')
                      }
                    }}
                  >
                    {r.archived ? 'Restore' : 'Archive'}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
