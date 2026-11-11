import { useState, useRef, useEffect, useCallback } from 'react'
import type { ApiClient } from '../api'
import type { ChatMessage, Source } from '../types'
import { useDocPreview, DocPreviewModal } from './DocPreview'

interface Props {
  client: ApiClient
}

export default function ChatView({ client }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [sessionId, setSessionId] = useState<string | undefined>()
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const docPreview = useDocPreview(client)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  const sendMessage = useCallback(async () => {
    const question = input.trim()
    if (!question || loading) return

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: question,
    }

    setMessages((prev) => [...prev, userMsg])
    setInput('')
    setLoading(true)
    setError(null)

    try {
      const res = await client.query(question, sessionId)
      setSessionId(res.session_id)

      const assistantMsg: ChatMessage = {
        id: res.message_id,
        role: 'assistant',
        content: res.answer,
        sources: res.sources,
        latency_ms: res.latency_ms,
        feedback: null,
      }
      setMessages((prev) => [...prev, assistantMsg])
    } catch (e) {
      setError((e as Error).message)
      // Remove the user message on failure so they can retry
      setMessages((prev) => prev.filter((m) => m.id !== userMsg.id))
      setInput(question)
    } finally {
      setLoading(false)
      setTimeout(() => inputRef.current?.focus(), 50)
    }
  }, [client, input, loading, sessionId])

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  async function handleFeedback(msgId: string, rating: 1 | -1) {
    try {
      await client.feedback(msgId, rating)
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, feedback: rating } : m))
      )
    } catch {
      // Feedback failure is silent — not critical
    }
  }

  function resetChat() {
    setMessages([])
    setSessionId(undefined)
    setError(null)
    setInput('')
    inputRef.current?.focus()
  }

  return (
    <div className="flex flex-col h-full">
      {/* Message area */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="max-w-2xl mx-auto space-y-4">

          {messages.length === 0 && !loading && (
            <div className="text-center py-16 text-gray-400">
              <p className="text-2xl mb-2">💬</p>
              <p className="font-medium text-gray-500">Ask anything about your documents</p>
              <p className="text-sm mt-1">Answers cite the exact source paragraphs.</p>
            </div>
          )}

          {messages.map((msg) => (
            <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] ${msg.role === 'user' ? 'order-2' : ''}`}>
                {/* Bubble */}
                <div
                  className={`rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'bg-blue-600 text-white rounded-br-sm'
                      : 'bg-white border border-gray-200 text-gray-900 rounded-bl-sm'
                  }`}
                >
                  {msg.content}
                </div>

                {/* Assistant extras */}
                {msg.role === 'assistant' && (
                  <div className="mt-2 space-y-2">
                    {/* Sources */}
                    {msg.sources && msg.sources.length > 0 && (
                      <SourceList sources={msg.sources} onOpen={docPreview.open} />
                    )}

                    {/* Feedback + latency */}
                    <div className="flex items-center gap-3 pl-1">
                      <FeedbackButtons
                        messageId={msg.id}
                        current={msg.feedback ?? null}
                        onFeedback={handleFeedback}
                      />
                      {msg.latency_ms !== undefined && (
                        <span className="text-xs text-gray-300">{msg.latency_ms}ms</span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* Loading indicator */}
          {loading && (
            <div className="flex justify-start">
              <div className="bg-white border border-gray-200 rounded-2xl rounded-bl-sm px-4 py-3">
                <div className="flex gap-1.5 items-center h-4">
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      className="w-1.5 h-1.5 bg-gray-300 rounded-full animate-bounce"
                      style={{ animationDelay: `${i * 0.15}s` }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-600 text-center">
              {error}
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Input bar */}
      <div className="border-t border-gray-200 bg-white px-4 py-3 shrink-0">
        <div className="max-w-2xl mx-auto flex gap-2 items-end">
          {messages.length > 0 && (
            <button
              onClick={resetChat}
              title="New chat"
              className="shrink-0 text-gray-400 hover:text-gray-600 p-2 rounded-lg hover:bg-gray-100 transition-colors mb-0.5"
            >
              ✕
            </button>
          )}
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask a question… (Enter to send, Shift+Enter for newline)"
            rows={1}
            className="flex-1 border border-gray-300 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none leading-relaxed"
            style={{ maxHeight: '120px', overflowY: 'auto' }}
          />
          <button
            onClick={sendMessage}
            disabled={!input.trim() || loading}
            className="shrink-0 bg-blue-600 text-white rounded-xl px-4 py-2.5 text-sm font-medium hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors mb-0.5"
          >
            Send
          </button>
        </div>
      </div>

      <DocPreviewModal {...docPreview} onClose={docPreview.close} />
    </div>
  )
}

// ── Source list ───────────────────────────────────────────────────────────────

function SourceList({
  sources,
  onOpen,
}: {
  sources: Source[]
  onOpen: (docId: string, label: string) => void
}) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="ml-1">
      <button
        onClick={() => setExpanded((v) => !v)}
        className="text-xs text-gray-400 hover:text-gray-600 flex items-center gap-1"
      >
        <span>{expanded ? '▾' : '▸'}</span>
        {sources.length} source{sources.length !== 1 ? 's' : ''}
      </button>

      {expanded && (
        <div className="mt-1.5 space-y-1.5">
          {sources.map((src, i) => (
            <div
              key={src.doc_id + i}
              className={`rounded-lg px-3 py-2 border ${
                src.match_type === 'exact'
                  ? 'bg-green-50 border-green-200'
                  : 'bg-gray-50 border-gray-200'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <button
                  onClick={() => onOpen(src.doc_id, src.doc_title)}
                  title="Open original text"
                  className="text-xs font-medium text-blue-600 hover:text-blue-800 hover:underline text-left"
                >
                  {src.doc_title}
                </button>
                {src.match_type === 'exact' ? (
                  <span className="text-xs font-semibold text-green-700 bg-green-100 px-1.5 py-0.5 rounded-full ml-2">
                    ✓ Exact match
                  </span>
                ) : (
                  <span className="text-xs text-gray-400 ml-2">
                    {Math.round(src.score * 100)}% similar
                  </span>
                )}
              </div>
              {src.excerpt && (
                <p className="text-xs text-gray-500 leading-relaxed line-clamp-3">{src.excerpt}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Feedback buttons ──────────────────────────────────────────────────────────

function FeedbackButtons({
  messageId,
  current,
  onFeedback,
}: {
  messageId: string
  current: 1 | -1 | null
  onFeedback: (id: string, rating: 1 | -1) => void
}) {
  return (
    <div className="flex gap-1">
      <button
        onClick={() => onFeedback(messageId, 1)}
        title="Helpful"
        className={`text-sm px-1.5 py-0.5 rounded transition-colors ${
          current === 1 ? 'text-green-600 bg-green-50' : 'text-gray-300 hover:text-gray-500'
        }`}
      >
        👍
      </button>
      <button
        onClick={() => onFeedback(messageId, -1)}
        title="Not helpful"
        className={`text-sm px-1.5 py-0.5 rounded transition-colors ${
          current === -1 ? 'text-red-500 bg-red-50' : 'text-gray-300 hover:text-gray-500'
        }`}
      >
        👎
      </button>
    </div>
  )
}
