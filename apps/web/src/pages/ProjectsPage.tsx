import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import TopBar from '../components/TopBar'
import LoadingSpinner from '../components/LoadingSpinner'
import EmptyState from '../components/EmptyState'
import { useProjects, type Project } from '../hooks'

function CreateProjectModal({ onClose, onCreate }: { onClose: () => void; onCreate: (p: Partial<Project>) => Promise<void> }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [rootPath, setRootPath] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const getFocusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    ))
    const initialFocus = dialog.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled])') ?? getFocusable()[0]
    initialFocus?.focus()
    const handleDialogKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); return }
      if (event.key !== 'Tab') return
      const focusable = getFocusable()
      if (!focusable.length) { event.preventDefault(); dialog.focus(); return }
      const first = focusable[0]!
      const last = focusable[focusable.length - 1]!
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault(); last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault(); first.focus()
      }
    }
    document.addEventListener('keydown', handleDialogKeyDown)
    return () => { document.removeEventListener('keydown', handleDialogKeyDown); previousFocus?.focus() }
  }, [onClose])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) { setError('Project name is required.'); return }
    setBusy(true)
    setError(null)
    try {
      await onCreate({ name: name.trim(), description: description.trim() || undefined, rootPath: rootPath.trim() || undefined })
      onClose()
    } catch (err) {
      setError((err as Error).message ?? 'Failed to create project')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div ref={dialogRef} className="modal-card" role="dialog" aria-modal="true" aria-labelledby="create-project-title" tabIndex={-1}>
        <div className="modal-header">
          <h2 id="create-project-title">New Project</h2>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <form className="auth-form" onSubmit={(e) => void handleSubmit(e)}>
          <div className="form-group">
            <label className="form-label" htmlFor="proj-name">Name</label>
            <input id="proj-name" className="form-input" type="text" value={name} onChange={e => setName(e.target.value)} placeholder="My Project" required />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="proj-desc">Description (optional)</label>
            <input id="proj-desc" className="form-input" type="text" value={description} onChange={e => setDescription(e.target.value)} placeholder="Short description" />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="proj-path">Root path (optional)</label>
            <input id="proj-path" className="form-input" type="text" value={rootPath} onChange={e => setRootPath(e.target.value)} placeholder="/path/to/project or leave blank" />
            <span className="form-hint">Leave blank for GitHub-connected or remote projects.</span>
          </div>
          {error && <div className="form-error" role="alert">{error}</div>}
          <div className="modal-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default function ProjectsPage() {
  const { projects, isLoading, create, scan, remove } = useProjects()
  const [showCreate, setShowCreate] = useState(false)
  const closeCreate = useCallback(() => setShowCreate(false), [])
  const [scanning, setScanning] = useState<string | null>(null)
  const [scanError, setScanError] = useState<{ id: string; msg: string } | null>(null)

  const handleScan = async (id: string) => {
    setScanning(id)
    setScanError(null)
    try {
      await scan(id)
    } catch (err) {
      setScanError({ id, msg: (err as Error).message ?? 'Scan failed' })
    } finally {
      setScanning(null)
    }
  }

  return (
    <div className="page-layout">
      <TopBar />
      <main id="main-content" className="page-body">
        <div className="page-header">
          <h1 className="page-title">Projects</h1>
          <button className="btn btn-primary" onClick={() => setShowCreate(true)}>+ New Project</button>
        </div>

        {isLoading ? (
          <LoadingSpinner label="Loading projects…" />
        ) : projects.length === 0 ? (
          <EmptyState
            icon="📁"
            title="No projects yet"
            description="Create a project to connect your codebase to the agent."
            action={{ label: 'New Project', onClick: () => setShowCreate(true) }}
          />
        ) : (
          <div className="projects-grid">
            {projects.map((p: Project) => (
              <div key={p.id} className="project-card">
                <div className="project-card-header">
                  <h3 className="project-name">{p.name}</h3>
                  {p.language && <span className="project-lang">{p.language}</span>}
                  {p.framework && <span className="project-framework">{p.framework}</span>}
                </div>

                {p.description && <p className="project-desc">{p.description}</p>}

                {p.rootPath && (
                  <code className="project-path">{p.rootPath}</code>
                )}

                <div className="project-meta">
                  <span className={`scan-badge scan-${p.scanStatus ?? 'none'}`}>
                    {p.scanStatus ?? 'not scanned'}
                  </span>
                  <span className="project-date">{new Date(p.updatedAt).toLocaleDateString()}</span>
                </div>

                {scanError?.id === p.id && (
                  <div className="form-error">{scanError.msg}</div>
                )}

                <div className="project-actions">
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => void handleScan(p.id)}
                    disabled={scanning === p.id}
                  >
                    {scanning === p.id ? 'Scanning…' : '🔍 Scan'}
                  </button>
                  <button
                    className="btn btn-ghost btn-sm btn-danger"
                    onClick={() => remove(p.id)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {showCreate && (
        <CreateProjectModal
          onClose={closeCreate}
          onCreate={async (payload) => { await create(payload) }}
        />
      )}
    </div>
  )
}
