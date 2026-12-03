import { useState, useRef, useCallback } from 'react'
import { useWorkspaceStore } from '../store/workspace'
import { useAuth, useConversations, useConversationAttachments, useMessages } from '../hooks'
import { streamConversationMessage, ApiError } from '../lib/api'
import ConversationList from '../components/ConversationList'
import MessageThread from '../components/MessageThread'
import ModelSelector from '../components/ModelSelector'
import ModeSelector from '../components/ModeSelector'
import ProjectSelector from '../components/ProjectSelector'
import TaskTracePane from '../components/TaskTracePane'
import TopBar from '../components/TopBar'
import LoadingSpinner from '../components/LoadingSpinner'

export default function WorkspacePage() {
  const { user } = useAuth()
  const {
    activeConversationId, setActiveConversationId,
    selectedProvider, selectedModelId, mode,
  } = useWorkspaceStore()

  const { conversations, create: createConversation } = useConversations()
  const { messages, isLoading: messagesLoading, refetch: refetchMessages } = useMessages(activeConversationId)
  const { attachments, upload: uploadAttachment, isUploading: isUploadingAttachment } = useConversationAttachments(activeConversationId)

  const [input, setInput] = useState('')
  const [streamingContent, setStreamingContent] = useState<string | undefined>(undefined)
  const [isStreaming, setIsStreaming] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [attachmentError, setAttachmentError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const attachmentInputRef = useRef<HTMLInputElement>(null)

  const handleNewConversation = useCallback(async () => {
    if (!user) return
    const conv = await createConversation({
      title: 'New conversation',
      providerId: selectedProvider ?? undefined,
      modelId: selectedModelId ?? undefined,
      mode,
    })
    setActiveConversationId(conv.id)
  }, [user, createConversation, selectedProvider, selectedModelId, mode, setActiveConversationId])

  const handleSelectConversation = useCallback((id: string) => {
    setActiveConversationId(id)
  }, [setActiveConversationId])

  const handleSend = useCallback(async () => {
    if (!activeConversationId || !input.trim() || isStreaming) return
    const content = input.trim()
    setInput('')
    setSendError(null)
    setIsStreaming(true)
    setStreamingContent('')

    const controller = new AbortController()
    let cancelled = false
    controller.signal.addEventListener('abort', () => { cancelled = true }, { once: true })
    abortRef.current = controller

    try {
      const gen = streamConversationMessage(activeConversationId, {
        content,
        modelId: selectedModelId ?? undefined,
        provider: selectedProvider ?? undefined,
      }, controller.signal)

      let accumulated = ''
      for await (const chunk of gen) {
        if (cancelled) break
        if (chunk.type === 'delta') {
          accumulated += chunk.content
          setStreamingContent(accumulated)
        } else if (chunk.type === 'error') {
          setSendError(chunk.error)
          break
        } else if (chunk.type === 'done') {
          break
        }
      }
    } catch (err) {
      if (!cancelled) {
        if (err instanceof ApiError) setSendError(err.message)
        else setSendError('An unexpected error occurred')
      }
    } finally {
      if (!cancelled) {
        setIsStreaming(false)
        setStreamingContent(undefined)
        await refetchMessages()
      }
      abortRef.current = null
    }
  }, [activeConversationId, input, isStreaming, selectedModelId, selectedProvider, refetchMessages])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void handleSend()
    }
  }

  const handleAbort = () => {
    abortRef.current?.abort()
    setIsStreaming(false)
    setStreamingContent(undefined)
  }

  const handleAttachmentSelection = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    setAttachmentError(null)
    if (!file) return
    if (!activeConversationId) {
      setAttachmentError('Create or select a conversation before attaching a file.')
      return
    }
    if (file.size > 250_000) {
      setAttachmentError('Text files must be 250 KB or smaller.')
      return
    }
    const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
    const mimeType = file.type || ({ '.txt': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv', '.json': 'application/json' } as Record<string, string>)[extension]
    if (!mimeType) {
      setAttachmentError('Choose a TXT, Markdown, CSV, or JSON text file.')
      return
    }
    try {
      const contentText = await file.text()
      if (contentText.includes('\0')) {
        setAttachmentError('Binary files are not supported.')
        return
      }
      await uploadAttachment({ filename: file.name, mimeType, contentText })
    } catch (error) {
      setAttachmentError(error instanceof Error ? error.message : 'The file could not be attached.')
    }
  }

  // Auto-resize textarea
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value)
    const ta = e.target
    ta.style.height = 'auto'
    ta.style.height = `${Math.min(ta.scrollHeight, 200)}px`
  }

  const activeConversation = conversations.find(c => c.id === activeConversationId)

  return (
    <div className="workspace-layout">
      <TopBar />

      <div className="workspace-body">
        {/* Left sidebar — conversation list */}
        <ConversationList
          onSelect={handleSelectConversation}
          onCreate={handleNewConversation}
        />

        {/* Main — chat pane */}
        <main id="main-content" className="chat-pane">
          <div className="chat-controls-bar">
            <ProjectSelector />
            <ModelSelector />
            <ModeSelector />
          </div>

          {!activeConversationId ? (
            <div className="chat-welcome">
              <img className="welcome-icon" src="/logo-icon.svg" alt="" aria-hidden="true" />
              <h2>CODX AI — Code Beyond Limits</h2>
              <p>Select a conversation or start a new one to begin.</p>
              <button className="btn btn-primary" onClick={handleNewConversation}>
                New conversation
              </button>
            </div>
          ) : (
            <>
              {activeConversation && (
                <div className="chat-title-bar">
                  <span>{activeConversation.title}</span>
                </div>
              )}

              <div className="chat-messages">
                {messagesLoading
                  ? <LoadingSpinner label="Loading messages…" />
                  : (
                    <MessageThread
                      messages={messages}
                      streamingContent={streamingContent}
                      isStreaming={isStreaming}
                    />
                  )
                }
              </div>

              <div className="chat-input-area">
                {attachments.length > 0 && (
                  <div className="chat-attachments" role="group" aria-label="Attached files">
                    {attachments.map(file => (
                      <span className="chat-attachment-chip" key={file.id} title={`${file.sizeBytes} bytes`}>
                        {file.filename}
                      </span>
                    ))}
                  </div>
                )}
                {attachmentError && <div className="chat-error" role="alert">{attachmentError}</div>}
                <input
                  ref={attachmentInputRef}
                  className="sr-only"
                  type="file"
                  accept=".txt,.md,.csv,.json,text/plain,text/markdown,text/csv,application/json"
                  aria-label="Choose a text attachment"
                  onChange={event => void handleAttachmentSelection(event)}
                />
                {sendError && (
                  <div className="chat-error" role="alert">
                    <span>⚠ {sendError}</span>
                    <button className="btn btn-ghost btn-xs" onClick={() => setSendError(null)} aria-label="Dismiss send error">✕</button>
                  </div>
                )}
                <div className="chat-input-row">
                  <textarea
                    ref={textareaRef}
                    className="chat-textarea"
                    aria-label="Message the CODX AI assistant"
                    placeholder={`${mode === 'ask' ? 'Ask a question…' : mode === 'plan' ? 'Describe what to plan…' : mode === 'agent' ? 'Tell the agent what to do…' : 'Describe what to debug…'} (Enter to send, Shift+Enter for newline)`}
                    value={input}
                    onChange={handleInputChange}
                    onKeyDown={handleKeyDown}
                    disabled={isStreaming}
                    rows={1}
                  />
                  <div className="chat-send-col">
                    <button
                      className="btn btn-ghost"
                      type="button"
                      onClick={() => attachmentInputRef.current?.click()}
                      disabled={isUploadingAttachment || isStreaming}
                    >
                      {isUploadingAttachment ? 'Attaching…' : 'Attach text file'}
                    </button>
                    {isStreaming ? (
                      <button className="btn btn-danger" onClick={handleAbort}>Stop</button>
                    ) : (
                      <button
                        className="btn btn-primary"
                        onClick={() => void handleSend()}
                        disabled={!input.trim() || !activeConversationId}
                      >
                        Send
                      </button>
                    )}
                  </div>
                </div>
                <div className="chat-status-bar">
                  <span>Mode: {mode}</span>
                  {selectedModelId && <span>Model: {selectedModelId}</span>}
                  {!selectedModelId && <span className="status-warn">⚠ No model selected — go to Models to configure</span>}
                </div>
              </div>
            </>
          )}
        </main>

        {/* Right sidebar — task trace */}
        {activeConversationId && (
          <aside className="task-sidebar">
            <TaskTracePane conversationId={activeConversationId} />
          </aside>
        )}
      </div>
    </div>
  )
}
