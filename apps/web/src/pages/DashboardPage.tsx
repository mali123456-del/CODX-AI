import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import TopBar from '../components/TopBar'
import LoadingSpinner from '../components/LoadingSpinner'
import { useAuth, useConversations, useModels, useProjects, useProviders, type AgentTask } from '../hooks'
import { apiRequest } from '../lib/api'
import { useWorkspaceStore } from '../store/workspace'

interface HealthResponse {
  status: string
  dialect: string
  timestamp: string
}

interface ProviderSummary {
  provider: string
  enabled: boolean
}

export default function DashboardPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const setActiveConversationId = useWorkspaceStore(state => state.setActiveConversationId)
  const { conversations, isLoading: conversationsLoading } = useConversations()
  const { projects, isLoading: projectsLoading } = useProjects()
  const { providers, isLoading: providersLoading } = useProviders()
  const { models, isLoading: modelsLoading } = useModels()
  const { data: tasksResponse, isLoading: tasksLoading } = useQuery<{ tasks: AgentTask[] }>({
    queryKey: ['tasks', 'dashboard'],
    queryFn: () => apiRequest('/tasks'),
    refetchInterval: 15_000,
  })
  const { data: health, isLoading: healthLoading, error: healthError } = useQuery<HealthResponse>({
    queryKey: ['health'],
    queryFn: () => apiRequest('/health'),
    refetchInterval: 30_000,
  })

  const recentConversations = [...conversations]
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, 5)
  const recentProjects = [...projects]
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, 4)
  const tasks = tasksResponse?.tasks ?? []
  const pendingApprovals = tasks.filter(task => task.state === 'awaiting_approval')
  const configuredProviders = (providers as ProviderSummary[]).filter(provider => provider.enabled)
  const enabledModels = models.filter(model => model.enabled && model.available)
  const loading = conversationsLoading || projectsLoading || providersLoading || modelsLoading || tasksLoading

  const openTask = (task: AgentTask) => {
    if (task.conversationId) setActiveConversationId(task.conversationId)
    navigate('/workspace')
  }

  return (
    <div className="page-layout dashboard-layout">
      <TopBar />
      <main id="main-content" className="page-body dashboard-body">
        <section className="dashboard-hero">
          <div>
            <span className="eyebrow">CODX AI · COMMAND CENTER</span>
            <h1 className="page-title">Welcome back{user?.name ? `, ${user.name}` : ''}</h1>
            <p>Pick up a conversation, continue a project, or review agent work.</p>
          </div>
          <div className="dashboard-actions">
            <Link className="btn btn-primary" to="/workspace">Open workspace</Link>
            <Link className="btn btn-ghost" to="/projects">View projects</Link>
          </div>
        </section>

        {loading ? <LoadingSpinner label="Loading your workspace…" /> : (
          <>
            <section className="dashboard-metrics" aria-label="Workspace overview">
              <div className="dashboard-metric"><span>Projects</span><strong>{projects.length}</strong><Link to="/projects">Browse projects</Link></div>
              <div className="dashboard-metric"><span>Conversations</span><strong>{conversations.length}</strong><Link to="/workspace">Open chat</Link></div>
              <div className="dashboard-metric"><span>Pending approvals</span><strong>{pendingApprovals.length}</strong><span className="metric-note">Agent tasks awaiting your review</span></div>
              <div className="dashboard-metric"><span>Enabled models</span><strong>{enabledModels.length}</strong><Link to="/models">Manage providers</Link></div>
            </section>

            <div className="dashboard-grid">
              <section className="dashboard-panel">
                <div className="dashboard-panel-heading"><div><span className="eyebrow">RECENT</span><h2>Conversations</h2></div><Link to="/workspace">All conversations</Link></div>
                {recentConversations.length ? (
                  <ul className="dashboard-list">
                    {recentConversations.map(conversation => (
                      <li key={conversation.id}>
                        <button className="dashboard-list-button" onClick={() => { setActiveConversationId(conversation.id); navigate('/workspace') }}>
                          <span className="dashboard-list-title">{conversation.title || 'New conversation'}</span>
                          <span className="dashboard-list-meta">{new Date(conversation.updatedAt).toLocaleDateString()}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : <p className="dashboard-empty">No conversations yet. <Link to="/workspace">Start a chat</Link>.</p>}
              </section>

              <section className="dashboard-panel">
                <div className="dashboard-panel-heading"><div><span className="eyebrow">YOUR CODE</span><h2>Projects</h2></div><Link to="/projects">All projects</Link></div>
                {recentProjects.length ? (
                  <ul className="dashboard-list">
                    {recentProjects.map(project => (
                      <li key={project.id}>
                        <Link className="dashboard-list-button" to="/projects">
                          <span className="dashboard-list-title">{project.name}</span>
                          <span className="dashboard-list-meta">{project.scanStatus ?? 'Not scanned'}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : <p className="dashboard-empty">No projects yet. <Link to="/projects">Create a project</Link> to connect a codebase.</p>}
              </section>

              <section className="dashboard-panel">
                <div className="dashboard-panel-heading"><div><span className="eyebrow">AGENT WORK</span><h2>Needs review</h2></div><Link to="/workspace">Agent workspace</Link></div>
                {pendingApprovals.length ? (
                  <ul className="dashboard-list">
                    {pendingApprovals.slice(0, 5).map(task => (
                      <li key={task.id} className="dashboard-task-row">
                        <div><span className="dashboard-list-title">{task.title}</span><span className="dashboard-list-meta">{task.mode} · awaiting approval</span></div>
                        <button className="btn btn-sm" onClick={() => openTask(task)}>Review</button>
                      </li>
                    ))}
                  </ul>
                ) : <p className="dashboard-empty">No tasks are waiting for approval.</p>}
              </section>

              <section className="dashboard-panel dashboard-status-panel">
                <div className="dashboard-panel-heading"><div><span className="eyebrow">CONNECTIONS</span><h2>System status</h2></div><Link to="/models">Provider settings</Link></div>
                <div className="dashboard-status-row"><span>API</span><span className={health?.status === 'ok' ? 'status-good' : 'status-bad'}>{healthLoading ? 'Checking…' : healthError ? 'Unavailable' : 'Connected'}</span></div>
                {health?.dialect && <div className="dashboard-status-row"><span>Database</span><span>{health.dialect}</span></div>}
                <div className="dashboard-status-row"><span>Providers</span><span>{configuredProviders.length} configured</span></div>
                <p className="dashboard-status-note">Provider credentials stay under your control. Usage depends on your configured provider and its plan.</p>
              </section>
            </div>
          </>
        )}
      </main>
    </div>
  )
}
