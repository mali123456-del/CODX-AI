import { useTasks, type AgentTask } from '../hooks'

const RISK_COLORS: Record<string, string> = {
  low: 'risk-low', medium: 'risk-medium', high: 'risk-high', critical: 'risk-critical',
}

const STATE_ICONS: Record<string, string> = {
  idle: '○', planning: '📋', awaiting_approval: '⏳', approved: '✅', rejected: '❌',
  executing: '⚡', paused: '⏸', completed: '✓', failed: '✗', cancelled: '⊘',
}

interface TaskTracePaneProps {
  conversationId: string
}

export default function TaskTracePane({ conversationId }: TaskTracePaneProps) {
  const { tasks, isLoading, approve, pause, resume, cancel } = useTasks(conversationId)

  if (isLoading) return <div className="task-pane-loading"><div className="spinner spinner-sm" /></div>

  if (tasks.length === 0) {
    return (
      <div className="task-pane-empty">
        <p>No agent tasks yet.</p>
        <small>Switch to Plan or Agent mode and send a request.</small>
      </div>
    )
  }

  return (
    <div className="task-trace-pane">
      <div className="task-pane-header">Agent Activity</div>
      {tasks.map((task: AgentTask) => (
        <div key={task.id} className="task-card">
          <div className="task-card-header">
            <span className="task-state-icon">{STATE_ICONS[task.state] ?? '○'}</span>
            <span className="task-title">{task.title}</span>
            {task.riskLevel && (
              <span className={`risk-badge ${RISK_COLORS[task.riskLevel] ?? ''}`}>{task.riskLevel}</span>
            )}
          </div>

          <div className="task-meta">
            <span className="task-state">{task.state}</span>
            <span className="task-mode">{task.mode}</span>
          </div>

          {task.state === 'awaiting_approval' && (
            <div className="approval-actions">
              <p className="approval-prompt">This task requires your approval before proceeding.</p>
              <div className="approval-buttons">
                <button
                  className="btn btn-success btn-sm"
                  onClick={() => approve({ id: task.id, decision: 'approved' })}
                >
                  ✓ Approve
                </button>
                <button
                  className="btn btn-danger btn-sm"
                  onClick={() => approve({ id: task.id, decision: 'rejected', comment: 'User rejected' })}
                >
                  ✕ Reject
                </button>
              </div>
            </div>
          )}

          <div className="task-controls">
            {task.state === 'executing' && (
              <button className="btn btn-ghost btn-xs" onClick={() => pause(task.id)}>Pause</button>
            )}
            {task.state === 'paused' && (
              <button className="btn btn-ghost btn-xs" onClick={() => resume(task.id)}>Resume</button>
            )}
            {['planning', 'executing', 'paused', 'awaiting_approval'].includes(task.state) && (
              <button className="btn btn-ghost btn-xs" onClick={() => cancel(task.id)}>Cancel</button>
            )}
          </div>

          {Array.isArray(task.steps) && task.steps.length > 0 && (
            <div className="task-steps">
              {(task.steps as Array<{ tool?: string; state?: string; output?: string; error?: string }>)
                .slice(-5)
                .map((step, i) => (
                  <div key={i} className={`task-step task-step-${step.state ?? 'pending'}`}>
                    <span className="step-icon">{step.state === 'completed' ? '✓' : step.state === 'failed' ? '✗' : '·'}</span>
                    <span className="step-tool">{step.tool ?? 'step'}</span>
                    {step.error && <span className="step-error">{step.error}</span>}
                  </div>
                ))}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
