import { useState, type FormEvent } from 'react'
import { BarChart3, RefreshCw, Trash2 } from 'lucide-react'
import TopBar from '../components/TopBar'
import LoadingSpinner from '../components/LoadingSpinner'
import { useModels, useProviders, type ModelRecord } from '../hooks'
import { apiRequest } from '../lib/api'

interface UsageData {
  totalTokens?: number
  totalCost?: number
  byProvider?: Record<string, { tokens: number; cost: number }>
}

type ProviderKey = 'gemini' | 'anthropic' | 'openai' | 'openai_compatible' | 'groq' | 'openrouter' | 'deepseek' | 'mistral' | 'xai' | 'together' | 'fireworks' | 'cerebras'

const PROVIDER_LABELS: Record<ProviderKey, string> = {
  gemini: 'Google Gemini',
  anthropic: 'Anthropic Claude',
  openai: 'OpenAI',
  openai_compatible: 'OpenAI-compatible gateway',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  deepseek: 'DeepSeek',
  mistral: 'Mistral AI',
  xai: 'xAI',
  together: 'Together AI',
  fireworks: 'Fireworks AI',
  cerebras: 'Cerebras',
}
const providerLabel = (provider: string) => PROVIDER_LABELS[provider as ProviderKey] ?? provider

function ProviderSetupForm({ onDone }: { onDone: (provider: ProviderKey) => void }) {
  const { configure } = useProviders()
  const [provider, setProvider] = useState<ProviderKey>('gemini')
  const [apiKey, setApiKey] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!apiKey.trim()) { setError('API key is required'); return }
    setBusy(true)
    setError(null)
    try {
      await configure({ provider, apiKey: apiKey.trim(), baseUrl: provider === 'openai_compatible' ? baseUrl.trim() : undefined })
      setApiKey('')
      setBaseUrl('')
      onDone(provider)
    } catch (err) {
      setError((err as Error).message ?? 'Failed to save provider key')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="provider-form" onSubmit={(e) => void handleSubmit(e)}>
      <h3>Add Provider Key</h3>
      <div className="form-group">
        <label className="form-label" htmlFor="provider-select">Provider</label>
        <select
          id="provider-select"
          className="select"
          value={provider}
          onChange={e => setProvider(e.target.value as typeof provider)}
        >
          <option value="gemini">Google Gemini</option>
          <option value="anthropic">Anthropic Claude</option>
          <option value="openai">OpenAI</option>
          <option value="openai_compatible">OpenAI-compatible gateway (FreeLLMAPI / custom)</option>
        </select>
      </div>
      {provider === 'openai_compatible' && (
        <div className="form-group">
          <label className="form-label" htmlFor="provider-base-url">Gateway Base URL</label>
          <input id="provider-base-url" className="form-input" type="url" placeholder="http://localhost:31415/v1" value={baseUrl} onChange={e => setBaseUrl(e.target.value)} required />
          <span className="form-hint">Use the gateway's OpenAI-compatible API base URL. Local/LAN targets are allowed; cloud metadata endpoints are blocked.</span>
        </div>
      )}
      <div className="form-group">
        <label className="form-label" htmlFor="api-key">API Key</label>
        <input
          id="api-key"
          className="form-input"
          type="password"
          placeholder="Paste your API key here — stored encrypted server-side"
          value={apiKey}
          onChange={e => setApiKey(e.target.value)}
          autoComplete="off"
          required
        />
        <span className="form-hint">
          Keys are encrypted at rest. They are never sent to the frontend.
          Obtain keys from:
          {provider === 'gemini' && <> <a className="link" href="https://ai.google.dev/gemini-api/docs" target="_blank" rel="noopener noreferrer">Google AI Studio</a></>}
          {provider === 'anthropic' && <> <a className="link" href="https://console.anthropic.com/" target="_blank" rel="noopener noreferrer">Anthropic Console</a></>}
          {provider === 'openai' && <> <a className="link" href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer">OpenAI Platform</a></>}
        </span>
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      <button className="btn btn-primary" type="submit" disabled={busy}>
        {busy ? 'Saving…' : 'Save Key & Discover Models'}
      </button>
    </form>
  )
}

export default function ModelsPage() {
  const { models, isLoading: modelsLoading, discover, toggleModel } = useModels()
  const { providers, remove: removeProvider } = useProviders()
  const [discovering, setDiscovering] = useState<string | null>(null)
  const [discoverError, setDiscoverError] = useState<{ provider: string; msg: string } | null>(null)
  const [usage, setUsage] = useState<UsageData | null>(null)
  const [usageLoading, setUsageLoading] = useState(false)

  const handleDiscover = async (provider: string) => {
    setDiscovering(provider)
    setDiscoverError(null)
    try {
      await discover(provider)
    } catch (err) {
      setDiscoverError({ provider, msg: (err as Error).message ?? 'Discovery failed' })
    } finally {
      setDiscovering(null)
    }
  }

  const loadUsage = async () => {
    setUsageLoading(true)
    try {
      const data = await apiRequest<UsageData>('/usage')
      setUsage(data)
    } catch { /* ignore */ } finally {
      setUsageLoading(false)
    }
  }

  const configuredProviders = new Set((providers as Array<{ provider: string }>).map(p => p.provider))
  const allProviders: ProviderKey[] = ['gemini', 'anthropic', 'openai', 'openai_compatible', 'groq', 'openrouter', 'deepseek', 'mistral', 'xai', 'together', 'fireworks', 'cerebras']

  const groupedModels = models.reduce<Record<string, ModelRecord[]>>((acc, m: ModelRecord) => {
    if (!acc[m.provider]) acc[m.provider] = []
    acc[m.provider]!.push(m)
    return acc
  }, {})

  return (
    <div className="page-layout">
      <TopBar />
      <main id="main-content" className="page-body">
        <div className="page-header">
          <h1 className="page-title">Models &amp; Providers</h1>
          <button className="btn btn-ghost" onClick={() => void loadUsage()} disabled={usageLoading}>
            {usageLoading ? 'Loading…' : <><BarChart3 size={15} aria-hidden="true" /> Usage</>}
          </button>
        </div>

        {usage && (
          <div className="usage-summary">
            <h3>Usage Summary</h3>
            <div className="usage-stats">
              {usage.totalTokens !== undefined && <span>Total tokens: {usage.totalTokens.toLocaleString()}</span>}
              {usage.totalCost !== undefined && <span>Estimated cost: ${usage.totalCost.toFixed(4)}</span>}
            </div>
            {usage.byProvider && (
              <table className="usage-table">
                <thead>
                  <tr><th>Provider</th><th>Tokens</th><th>Est. Cost</th></tr>
                </thead>
                <tbody>
                  {Object.entries(usage.byProvider).map(([prov, stats]) => (
                    <tr key={prov}>
                      <td>{providerLabel(prov)}</td>
                      <td>{stats.tokens.toLocaleString()}</td>
                      <td>${stats.cost.toFixed(4)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        <div className="models-layout">
          {/* Provider setup */}
          <section className="providers-section">
            <h2>Provider Keys</h2>
            <div className="providers-list">
              {allProviders.map(p => (
                <div key={p} className={`provider-row ${configuredProviders.has(p) ? 'configured' : ''}`}>
                  <div className="provider-info">
                    <span className="provider-name">{providerLabel(p)}</span>
                    <span className={`provider-status ${configuredProviders.has(p) ? 'active' : 'inactive'}`}>
                      {configuredProviders.has(p) ? '✓ Configured' : 'Not configured'}
                    </span>
                  </div>
                  <div className="provider-actions">
                    {configuredProviders.has(p) && (
                      <>
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={() => void handleDiscover(p)}
                          disabled={discovering === p}
                        >
                          {discovering === p ? 'Discovering…' : <><RefreshCw size={13} aria-hidden="true" /> Refresh models</>}
                        </button>
                        <button
                          className="btn btn-ghost btn-sm btn-danger"
                          onClick={() => removeProvider(p)}
                        >
                          <Trash2 size={13} aria-hidden="true" /> Remove
                        </button>
                      </>
                    )}
                  </div>
                  {discoverError?.provider === p && (
                    <div className="form-error">{discoverError.msg}</div>
                  )}
                </div>
              ))}
            </div>

            <ProviderSetupForm onDone={(provider) => void handleDiscover(provider)} />
          </section>

          {/* Model list */}
          <section className="models-section">
            <h2>Available Models</h2>
            {modelsLoading ? (
              <LoadingSpinner label="Loading models…" />
            ) : models.length === 0 ? (
              <div className="empty-state">
                <p>No verified models yet. Connect a provider and run model discovery. Only models returned by that provider will appear here.</p>
              </div>
            ) : (
              Object.entries(groupedModels).map(([prov, provModels]) => (
                <div key={prov} className="model-group">
                  <h3 className="model-group-title">{providerLabel(prov)}</h3>
                  <div className="model-list">
                    {provModels.map((m: ModelRecord) => (
                      <div key={`${m.provider}:${m.modelId}`} className={`model-row ${m.available ? '' : 'model-unavailable'}`}>
                        <div className="model-info">
                          <span className="model-name">{m.displayName}</span>
                          <span className="model-id">{m.modelId}</span>
                          <div className="model-caps">
                            {m.supportsStreaming && <span className="cap-badge">streaming</span>}
                            {m.supportsTools && <span className="cap-badge">tools</span>}
                            {m.supportsImages && <span className="cap-badge">vision</span>}
                            {m.contextWindow && <span className="cap-badge">{(m.contextWindow / 1000).toFixed(0)}K ctx</span>}
                          </div>
                        </div>
                        <div className="model-actions">
                          {m.available ? (
                            <button
                              className={`btn btn-sm ${m.enabled ? 'btn-primary' : 'btn-ghost'}`}
                              onClick={() => toggleModel({ provider: m.provider, modelId: m.modelId, enabled: !m.enabled })}
                            >
                              {m.enabled ? '✓ Enabled' : 'Enable'}
                            </button>
                          ) : (
                            <span className="model-unavail-label">Unavailable</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </section>
        </div>
      </main>
    </div>
  )
}
