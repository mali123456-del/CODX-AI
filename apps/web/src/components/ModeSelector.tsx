import { useWorkspaceStore } from '../store/workspace'

const MODES = [
  { value: 'ask', label: 'Ask', icon: '💬', description: 'Chat only — no file modifications' },
  { value: 'plan', label: 'Plan', icon: '📋', description: 'Generate plans — approval required before any execution' },
  { value: 'agent', label: 'Agent', icon: '⚡', description: 'Full agent — can read and modify files with approval' },
  { value: 'debug', label: 'Debug', icon: '🔍', description: 'Debug mode — read-only analysis and diagnosis' },
] as const

export default function ModeSelector() {
  const { mode, setMode } = useWorkspaceStore()
  const handleModeKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, current: typeof mode) => {
    const index = MODES.findIndex(item => item.value === current)
    let nextIndex = index
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % MODES.length
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (index - 1 + MODES.length) % MODES.length
    else return
    event.preventDefault()
    const next = MODES[nextIndex]!
    setMode(next.value)
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('[data-mode="' + next.value + '"]')?.focus())
  }

  return (
    <div className="mode-selector" role="radiogroup" aria-label="Agent mode">
      {MODES.map(m => (
        <button
          key={m.value}
          data-mode={m.value}
          tabIndex={mode === m.value ? 0 : -1}
          onKeyDown={event => handleModeKeyDown(event, m.value)}
          className={`mode-btn ${mode === m.value ? 'active' : ''}`}
          onClick={() => setMode(m.value as typeof mode)}
          role="radio"
          aria-checked={mode === m.value}
          title={m.description}
        >
          <span className="mode-icon">{m.icon}</span>
          <span className="mode-label">{m.label}</span>
        </button>
      ))}
    </div>
  )
}
