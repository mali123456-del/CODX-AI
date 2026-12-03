// React hooks — consolidated
import { useState, useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiRequest, setToken, clearToken, ApiError } from '../lib/api'

// ─── Types ──────────────────────────────────────────────────────────────────

export interface User {
  id: string; tenantId: string; email: string; name: string
}

interface AuthResponse {
  user: Omit<User, 'tenantId'>
  tenant: { id: string }
}

function mapAuthResponse(response: AuthResponse): User {
  return { ...response.user, tenantId: response.tenant.id }
}
export interface Conversation {
  id: string; tenantId: string; userId: string; projectId?: string
  title: string; providerId?: string; modelId?: string; mode: string
  createdAt: string; updatedAt: string
}
export interface Message {
  id: string; conversationId: string; role: 'user' | 'assistant' | 'system' | 'tool'
  content: string; modelId?: string; providerId?: string
  citations?: { chunkId: string; documentTitle: string; similarity: number }[]
  usageTokens?: number; usageCost?: number; createdAt: string
}
export interface ConversationAttachment {
  id: string; conversationId: string; filename: string; mimeType: string
  sizeBytes: number; createdAt: string
}
export interface Project {
  id: string; tenantId: string; name: string; description?: string
  rootPath?: string; language?: string; framework?: string
  scanStatus?: string; scanSummary?: unknown; createdAt: string; updatedAt: string
}
export interface ModelRecord {
  provider: string; modelId: string; displayName: string
  available: boolean; enabled: boolean
  supportsStreaming: boolean; supportsTools: boolean; supportsImages: boolean
  supportsFiles: boolean; supportsStructuredOutput: boolean
  contextWindow?: number; maxOutputTokens?: number
  unavailableReason?: string
}
export interface AgentTask {
  id: string; conversationId: string; projectId?: string; title: string
  state: string; mode: string; riskLevel?: string
  plan?: unknown; steps?: unknown[]; approvalRequired?: boolean
  idempotencyKey?: string; createdAt: string; updatedAt: string
}

// ─── Auth ────────────────────────────────────────────────────────────────────

export function useAuth() {
  const qc = useQueryClient()
  const { data: user, isLoading, error } = useQuery<User | null>({
    queryKey: ['auth', 'me'],
    queryFn: async () => {
      try { return mapAuthResponse(await apiRequest<AuthResponse>('/auth/me')) }
      catch (e) { if (e instanceof ApiError && e.status === 401) return null; throw e }
    },
    retry: false,
    staleTime: 60_000,
  })

  const loginMutation = useMutation({
    mutationFn: async (creds: { email: string; password: string }) => {
      const r = await apiRequest<{ token: string } & AuthResponse>('/auth/login', {
        method: 'POST', body: JSON.stringify(creds),
      })
      setToken(r.token)
      return mapAuthResponse(r)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['auth'] }),
  })

  const registerMutation = useMutation({
    mutationFn: async (creds: { email: string; password: string; displayName?: string }) => {
      const { displayName, ...account } = creds
      const r = await apiRequest<{ token: string } & AuthResponse>('/auth/register', {
        method: 'POST', body: JSON.stringify({ ...account, name: displayName }),
      })
      setToken(r.token)
      return mapAuthResponse(r)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['auth'] }),
  })

  const logout = useCallback(async () => {
    try { await apiRequest('/auth/logout', { method: 'POST' }) } catch { /* ignore */ }
    clearToken()
    qc.clear()
  }, [qc])

  return {
    user: user ?? null,
    isLoading,
    error,
    login: loginMutation.mutateAsync,
    register: registerMutation.mutateAsync,
    loginError: loginMutation.error,
    registerError: registerMutation.error,
    isLoggingIn: loginMutation.isPending,
    isRegistering: registerMutation.isPending,
    logout,
  }
}

// ─── Conversations ────────────────────────────────────────────────────────────

export function useConversations(projectId?: string, search?: string) {
  const qc = useQueryClient()
  const params = { ...(projectId ? { projectId } : {}), ...(search ? { q: search } : {}) }

  const { data, isLoading } = useQuery<Conversation[]>({
    queryKey: ['conversations', projectId, search],
    queryFn: async () => (await apiRequest<{ conversations: Conversation[] }>('/conversations', { params })).conversations,
  })

  const create = useMutation({
    mutationFn: async (payload: Partial<Conversation>) => (await apiRequest<{ conversation: Conversation }>('/conversations', {
      method: 'POST', body: JSON.stringify({ ...payload, provider: payload.providerId }),
    })).conversation,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['conversations'] }),
  })

  const remove = useMutation({
    mutationFn: (id: string) => apiRequest(`/conversations/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['conversations'] }),
  })

  const rename = useMutation({
    mutationFn: async ({ id, title }: { id: string; title: string }) =>
      (await apiRequest<{ conversation: Conversation }>(`/conversations/${id}`, {
        method: 'PATCH', body: JSON.stringify({ title }),
      })).conversation,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['conversations'] }),
  })

  return {
    conversations: data ?? [], isLoading,
    create: create.mutateAsync, remove: remove.mutateAsync, rename: rename.mutateAsync,
  }
}

export function useMessages(conversationId: string | null) {
  const { data, isLoading, refetch } = useQuery<Message[]>({
    queryKey: ['messages', conversationId],
    queryFn: async () => (await apiRequest<{ messages: Message[] }>(`/conversations/${conversationId}`)).messages,
    enabled: !!conversationId,
  })
  return { messages: data ?? [], isLoading, refetch }
}

export function useConversationAttachments(conversationId: string | null) {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery<ConversationAttachment[]>({
    queryKey: ['conversation-attachments', conversationId],
    queryFn: async () => (await apiRequest<{ attachments: ConversationAttachment[] }>(`/conversations/${conversationId}`)).attachments,
    enabled: !!conversationId,
  })
  const upload = useMutation({
    mutationFn: async ({ filename, mimeType, contentText }: { filename: string; mimeType: string; contentText: string }) =>
      apiRequest<{ attachment: ConversationAttachment }>(`/conversations/${conversationId}/attachments`, {
        method: 'POST', body: JSON.stringify({ filename, mimeType, contentText }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['conversation-attachments', conversationId] }),
  })
  return { attachments: data ?? [], isLoading, upload: upload.mutateAsync, isUploading: upload.isPending }
}

// ─── Projects ────────────────────────────────────────────────────────────────

export function useProjects() {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery<Project[]>({
    queryKey: ['projects'],
    queryFn: async () => (await apiRequest<{ projects: Project[] }>('/projects')).projects,
  })

  const create = useMutation({
    mutationFn: async (payload: Partial<Project>) => (await apiRequest<{ project: Project }>('/projects', {
      method: 'POST', body: JSON.stringify(payload),
    })).project,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['projects'] }),
  })

  const scan = useMutation({
    mutationFn: (id: string) => apiRequest(`/projects/${id}/scan`, { method: 'GET' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['projects'] }),
  })

  const remove = useMutation({
    mutationFn: (id: string) => apiRequest(`/projects/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['projects'] }),
  })

  return { projects: data ?? [], isLoading, create: create.mutateAsync, scan: scan.mutateAsync, remove: remove.mutateAsync }
}

// ─── Models ──────────────────────────────────────────────────────────────────

export function useModels() {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery<ModelRecord[]>({
    queryKey: ['models'],
    queryFn: async () => (await apiRequest<{ models: ModelRecord[] }>('/models')).models,
  })

  const discover = useMutation({
    mutationFn: (provider: string) =>
      apiRequest(`/providers/${provider}/discover`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['models'] }),
  })

  const toggleModel = useMutation({
    mutationFn: ({ provider, modelId, enabled }: { provider: string; modelId: string; enabled: boolean }) =>
      apiRequest(`/models/${provider}/${modelId}`, { method: 'PATCH', body: JSON.stringify({ enabled }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['models'] }),
  })

  return { models: data ?? [], isLoading, discover: discover.mutateAsync, toggleModel: toggleModel.mutateAsync }
}

export function useProviders() {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery<unknown[]>({
    queryKey: ['providers'],
    queryFn: async () => (await apiRequest<{ providers: unknown[] }>('/providers')).providers,
  })

  const configure = useMutation({
    mutationFn: (payload: { provider: string; apiKey: string; baseUrl?: string }) =>
      apiRequest('/providers', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['providers'] }); qc.invalidateQueries({ queryKey: ['models'] }) },
  })

  const remove = useMutation({
    mutationFn: (provider: string) => apiRequest(`/providers/${provider}`, { method: 'DELETE' }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['providers'] }); qc.invalidateQueries({ queryKey: ['models'] }) },
  })

  return { providers: data ?? [], isLoading, configure: configure.mutateAsync, remove: remove.mutateAsync }
}

// ─── Tasks ───────────────────────────────────────────────────────────────────

export function useTasks(conversationId?: string) {
  const qc = useQueryClient()
  const params = conversationId ? { conversationId } : undefined

  const { data, isLoading } = useQuery<AgentTask[]>({
    queryKey: ['tasks', conversationId],
    queryFn: async () => (await apiRequest<{ tasks: AgentTask[] }>('/tasks', { params })).tasks,
    enabled: !!conversationId,
    refetchInterval: 3000,
  })

  const create = useMutation({
    mutationFn: async (payload: Partial<AgentTask>) => (await apiRequest<{ task: AgentTask }>('/tasks', {
      method: 'POST', body: JSON.stringify(payload),
    })).task,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks'] }),
  })

  const start = useMutation({
    mutationFn: (id: string) => apiRequest(`/tasks/${id}/start`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks'] }),
  })

  const approve = useMutation({
    mutationFn: ({ id, decision, comment }: { id: string; decision: 'approved' | 'rejected'; comment?: string }) =>
      apiRequest(`/tasks/${id}/approve`, { method: 'POST', body: JSON.stringify({ decision, comment }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks'] }),
  })

  const pause = useMutation({
    mutationFn: (id: string) => apiRequest(`/tasks/${id}/pause`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks'] }),
  })

  const resume = useMutation({
    mutationFn: (id: string) => apiRequest(`/tasks/${id}/resume`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks'] }),
  })

  const cancel = useMutation({
    mutationFn: (id: string) => apiRequest(`/tasks/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks'] }),
  })

  return {
    tasks: data ?? [], isLoading,
    create: create.mutateAsync, start: start.mutateAsync,
    approve: approve.mutateAsync, pause: pause.mutateAsync,
    resume: resume.mutateAsync, cancel: cancel.mutateAsync,
  }
}

// ─── Generic error helpers ───────────────────────────────────────────────────

export function useFormState() {
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const clearMessages = () => { setError(null); setSuccess(null) }
  return { error, setError, success, setSuccess, clearMessages }
}
