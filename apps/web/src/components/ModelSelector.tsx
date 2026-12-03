import { useWorkspaceStore } from '../store/workspace'
import { useModels, type ModelRecord } from '../hooks'

export default function ModelSelector() {
  const { selectedProvider, selectedModelId, setSelectedProvider, setSelectedModelId } = useWorkspaceStore()
  const { models, isLoading } = useModels()

  const enabledModels = models.filter((m: ModelRecord) => m.available && m.enabled)
  const providers = [...new Set(enabledModels.map((m: ModelRecord) => m.provider))]

  const filteredModels = selectedProvider
    ? enabledModels.filter((m: ModelRecord) => m.provider === selectedProvider)
    : enabledModels
  const selectedValue = selectedProvider && selectedModelId ? `${selectedProvider}:${selectedModelId}` : ''

  if (isLoading) return <div className="model-selector-loading"><div className="spinner spinner-sm" /></div>

  if (enabledModels.length === 0) {
    return (
      <div className="model-selector-empty">
        <span>No models configured —</span>
        <a href="/models" className="link">add a provider key</a>
      </div>
    )
  }

  return (
    <div className="model-selector">
      {providers.length > 1 && (
        <select
          className="select select-sm"
          value={selectedProvider ?? ''}
          onChange={e => { setSelectedProvider(e.target.value || null); setSelectedModelId(null) }}
          aria-label="Select provider"
        >
          <option value="">All providers</option>
          {providers.map(p => <option key={p} value={p}>{p}</option>)}
        </select>
      )}

      <select
        className="select select-sm"
        value={selectedValue}
        onChange={e => {
          const [provider, ...modelParts] = e.target.value.split(':')
          const modelId = modelParts.join(':')
          const model = enabledModels.find((item: ModelRecord) => item.provider === provider && item.modelId === modelId)
          if (model) { setSelectedProvider(model.provider ?? null); setSelectedModelId(model.modelId ?? null) }
          else if (!e.target.value) setSelectedModelId(null)
        }}
        aria-label="Select model"
      >
        <option value="">Select model…</option>
        {filteredModels.map((m: ModelRecord) => (
          <option key={`${m.provider}:${m.modelId}`} value={`${m.provider}:${m.modelId}`}>
            {m.displayName}
            {m.contextWindow ? ` (${(m.contextWindow / 1000).toFixed(0)}K)` : ''}
          </option>
        ))}
      </select>
    </div>
  )
}
