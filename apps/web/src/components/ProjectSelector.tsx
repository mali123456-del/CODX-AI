import { useWorkspaceStore } from '../store/workspace'
import { useProjects, type Project } from '../hooks'

export default function ProjectSelector() {
  const { activeProjectId, setActiveProjectId } = useWorkspaceStore()
  const { projects, isLoading } = useProjects()

  if (isLoading) return <div className="spinner spinner-sm" />

  return (
    <select
      className="select select-sm"
      value={activeProjectId ?? ''}
      onChange={e => setActiveProjectId(e.target.value || null)}
      aria-label="Select project"
    >
      <option value="">No project</option>
      {projects.map((p: Project) => (
        <option key={p.id} value={p.id}>{p.name}</option>
      ))}
    </select>
  )
}
