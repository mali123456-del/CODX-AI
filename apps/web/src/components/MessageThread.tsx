import { useEffect, useRef } from 'react'
import type { Message } from '../hooks'

interface MessageThreadProps {
  messages: Message[]
  streamingContent?: string
  isStreaming?: boolean
}

function renderContent(text: string): React.ReactNode {
  // Split on code fences
  const parts = text.split(/(```[\s\S]*?```)/g)
  return parts.map((part, i) => {
    if (part.startsWith('```')) {
      const firstNewline = part.indexOf('\n')
      const lang = firstNewline > 3 ? part.slice(3, firstNewline).trim() : ''
      const code = firstNewline > 3 ? part.slice(firstNewline + 1, -3) : part.slice(3, -3)
      return (
        <pre key={i} className="code-block">
          {lang && <span className="code-lang">{lang}</span>}
          <code>{code}</code>
        </pre>
      )
    }
    // Inline code
    const inlineParts = part.split(/(`[^`]+`)/g)
    return (
      <span key={i}>
        {inlineParts.map((ip, j) =>
          ip.startsWith('`') && ip.endsWith('`')
            ? <code key={j} className="code-inline">{ip.slice(1, -1)}</code>
            : <span key={j}>{ip}</span>
        )}
      </span>
    )
  })
}

export default function MessageThread({ messages, streamingContent, isStreaming }: MessageThreadProps) {
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'auto' })
  }, [messages.length, streamingContent])

  if (messages.length === 0 && !isStreaming) {
    return (
      <div className="message-thread-empty">
        <div className="welcome-icon">⬡</div>
        <h2>CODX AI</h2>
        <p>Select a model and start coding. Ask about your project, request a plan, or tell the agent to implement something.</p>
      </div>
    )
  }

  return (
    <div className="message-thread">
      <div className="sr-only" role="status" aria-live="polite">{isStreaming ? "Assistant is responding." : ""}</div>
      {messages.map((msg) => (
        <div key={msg.id} className={`message message-${msg.role}`}>
          <div className="message-avatar">
            {msg.role === 'user' ? '👤' : msg.role === 'assistant' ? '⬡' : '🔧'}
          </div>
          <div className="message-body">
            <div className="message-header">
              <span className="message-role">{msg.role}</span>
              {msg.modelId && <span className="message-model">{msg.modelId}</span>}
              <span className="message-time">{new Date(msg.createdAt).toLocaleTimeString()}</span>
              {msg.usageTokens && (
                <span className="message-tokens">{msg.usageTokens.toLocaleString()} tokens</span>
              )}
            </div>
            <div className="message-content">
              {renderContent(msg.content)}
            </div>
            {msg.citations && msg.citations.length > 0 && (
              <div className="message-citations">
                <span className="citations-label">Sources:</span>
                {msg.citations.map((c, i) => (
                  <span key={i} className="citation-badge" title={`Similarity: ${(c.similarity * 100).toFixed(0)}%`}>
                    {c.documentTitle}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}

      {isStreaming && streamingContent !== undefined && (
        <div className="message message-assistant message-streaming">
          <div className="message-avatar">⬡</div>
          <div className="message-body">
            <div className="message-header">
              <span className="message-role">assistant</span>
              <span className="streaming-indicator">●</span>
            </div>
            <div className="message-content">
              {renderContent(streamingContent)}
              <span className="streaming-cursor" aria-hidden="true">▌</span>
            </div>
          </div>
        </div>
      )}

      <div ref={bottomRef} />
    </div>
  )
}
