import { create } from 'zustand'

export type AgentMode = 'ask' | 'plan' | 'agent' | 'debug'

export interface WorkspaceStore {
  theme: 'dark' | 'light'
  activeConversationId: string | null
  activeProjectId: string | null
  activeTaskId: string | null
  selectedProvider: string | null
  selectedModelId: string | null
  mode: AgentMode
  setTheme: (theme: 'dark' | 'light') => void
  toggleTheme: () => void
  setActiveConversationId: (id: string | null) => void
  setActiveProjectId: (id: string | null) => void
  setActiveTaskId: (id: string | null) => void
  setSelectedProvider: (p: string | null) => void
  setSelectedModelId: (m: string | null) => void
  setMode: (mode: AgentMode) => void
}

export const useWorkspaceStore = create<WorkspaceStore>((set) => ({
  theme: 'dark',
  activeConversationId: null,
  activeProjectId: null,
  activeTaskId: null,
  selectedProvider: null,
  selectedModelId: null,
  mode: 'ask',
  setTheme: (theme) => {
    document.documentElement.setAttribute('data-theme', theme)
    set({ theme })
  },
  toggleTheme: () =>
    set((s) => {
      const next = s.theme === 'dark' ? 'light' : 'dark'
      document.documentElement.setAttribute('data-theme', next)
      return { theme: next }
    }),
  setActiveConversationId: (activeConversationId) => set({ activeConversationId }),
  setActiveProjectId: (activeProjectId) => set({ activeProjectId }),
  setActiveTaskId: (activeTaskId) => set({ activeTaskId }),
  setSelectedProvider: (selectedProvider) => set({ selectedProvider }),
  setSelectedModelId: (selectedModelId) => set({ selectedModelId }),
  setMode: (mode) => set({ mode }),
}))
