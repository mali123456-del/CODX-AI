import { useEffect, useState } from 'react'
import { useWorkspaceStore } from '../store/workspace'
import { useConversations, type Conversation } from '../hooks'

interface ConversationListProps {
  onSelect: (id: string) => void
  onCreate: () => void
}

export default function ConversationList({ onSelect, onCreate }: ConversationListProps) {
  const activeConversationId = useWorkspaceStore(s => s.activeConversationId)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [draftTitle, setDraftTitle] = useState('')
  const [renameError, setRenameError] = useState<string | null>(null)
  const { conversations, isLoading, remove, rename } = useConversations(undefined, search)

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [query])

  const beginRename = (conversation: Conversation) => {
    setRenameError(null)
    setRenamingId(conversation.id)
    setDraftTitle(conversation.title)
  }

  const saveRename = async (id: string) => {
    const title = draftTitle.trim()
    if (!title) {
      setRenameError('Conversation title cannot be empty.')
      return
    }
    try {
      await rename({ id, title })
      setRenamingId(null)
      setRenameError(null)
    } catch (error) {
      setRenameError(error instanceof Error ? error.message : 'Could not rename conversation.')
    }
  }

  return (
    <aside className="conversation-list" aria-label="Conversation history">
      <div className="sidebar-header">
        <span className="sidebar-title">Conversations</span>
        <button className="btn btn-ghost btn-icon" onClick={onCreate} title="New conversation" aria-label="New conversation">
          ＋
        </button>
      </div>

      <div className="conversation-search">
        <label className="sr-only" htmlFor="conversation-search">Search conversations</label>
        <input
          id="conversation-search"
          className="form-input"
          type="search"
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder="Search conversations"
        />
      </div>

      {renameError && <div className="form-error conversation-list-error" role="alert">{renameError}</div>}

      {isLoading ? (
        <div className="sidebar-loading"><div className="spinner spinner-sm" /></div>
      ) : (
        <div className="sidebar-items">
          {conversations.length === 0 ? (
            <div className="sidebar-empty">
              <p>{search ? 'No matching conversations.' : 'No conversations yet.'}</p>
              {!search && <button className="btn btn-primary btn-sm" onClick={onCreate}>Start one</button>}
            </div>
          ) : (
            conversations.map((conversation: Conversation) => (
              <div
                key={conversation.id}
                className={`sidebar-item ${conversation.id === activeConversationId ? 'active' : ''}`}
              >
                {renamingId === conversation.id ? (
                  <div className="conversation-rename-form">
                    <label className="sr-only" htmlFor={`conversation-title-${conversation.id}`}>Conversation title</label>
                    <input
                      id={`conversation-title-${conversation.id}`}
                      className="form-input"
                      value={draftTitle}
                      maxLength={200}
                      autoFocus
                      onChange={event => setDraftTitle(event.target.value)}
                      onKeyDown={event => {
                        if (event.key === 'Enter') void saveRename(conversation.id)
                        if (event.key === 'Escape') setRenamingId(null)
                      }}
                    />
                    <button className="btn btn-ghost btn-xs" onClick={() => void saveRename(conversation.id)}>Save</button>
                    <button className="btn btn-ghost btn-xs" onClick={() => setRenamingId(null)}>Cancel</button>
                  </div>
                ) : (
                  <>
                    <button
                      className="sidebar-item-content sidebar-item-open"
                      type="button"
                      onClick={() => onSelect(conversation.id)}
                      aria-current={conversation.id === activeConversationId ? 'page' : undefined}
                    >
                      <span className="sidebar-item-title">{conversation.title || 'New conversation'}</span>
                      <span className="sidebar-item-meta">{new Date(conversation.updatedAt).toLocaleDateString()}</span>
                    </button>
                    <button
                      className="btn btn-ghost btn-icon btn-xs sidebar-item-rename"
                      onClick={() => beginRename(conversation)}
                      title="Rename conversation"
                      aria-label={`Rename ${conversation.title}`}
                    >
                      ✎
                    </button>
                    <button
                      className="btn btn-ghost btn-icon btn-xs sidebar-item-delete"
                      onClick={() => void remove(conversation.id)}
                      title="Delete conversation"
                      aria-label={`Delete ${conversation.title}`}
                    >
                      ✕
                    </button>
                  </>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </aside>
  )
}
