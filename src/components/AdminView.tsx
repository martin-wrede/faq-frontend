import { useState, useEffect, useRef, useCallback } from 'react'
import type { ApiClient } from '../api'
import type { Document, Usage, UsageMetric } from '../types'
import { extractText, needsExtraction } from '../extractText'

const STATUS_STYLES: Record<string, string> = {
  indexed:            'bg-green-100 text-green-800',
  indexing:           'bg-blue-100 text-blue-800',
  pending_extraction: 'bg-yellow-100 text-yellow-800',
  pending:            'bg-gray-100 text-gray-600',
  error:              'bg-red-100 text-red-800',
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('de-DE', {
    day: '2-digit', month: '2-digit', year: 'numeric',
  })
}

interface Props {
  client: ApiClient
}

type QueueStatus = 'pending' | 'extracting' | 'uploading' | 'done' | 'error'

interface QueuedFile {
  file: File
  status: QueueStatus
  error?: string
  /** Set when the file needed extraction but produced no usable text */
  warning?: string
}

/** Colour thresholds shared by both usage bars */
function barTone(percent: number | null) {
  if (percent === null) return 'bg-blue-500'
  if (percent >= 90) return 'bg-red-500'
  if (percent >= 70) return 'bg-amber-500'
  return 'bg-green-500'
}

function UsageBar({ label, metric, unit }: { label: string; metric: UsageMetric; unit: string }) {
  const unlimited = metric.max === null
  const pct = unlimited ? 0 : Math.min(100, metric.percent ?? 0)

  return (
    <div className="flex-1 min-w-[180px]">
      <div className="flex items-baseline justify-between mb-1">
        <span className="text-xs font-medium text-gray-600">{label}</span>
        <span className="text-xs text-gray-500 tabular-nums">
          {unlimited
            ? `${metric.used.toLocaleString()} ${unit}`
            : `${metric.used.toLocaleString()} / ${metric.max?.toLocaleString()}`}
        </span>
      </div>
      {unlimited ? (
        <div className="text-xs text-gray-400">Unlimited</div>
      ) : (
        <>
          <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${barTone(metric.percent)}`}
              style={{ width: `${pct}%` }}
            />
          </div>
          {pct >= 90 && (
            <p className="text-xs text-red-600 mt-1">
              {metric.used >= (metric.max ?? 0) ? 'Limit reached' : 'Almost full'}
            </p>
          )}
        </>
      )}
    </div>
  )
}

export default function AdminView({ client }: Props) {
  const [docs, setDocs] = useState<Document[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [usage, setUsage] = useState<Usage | null>(null)

  // Upload queue
  const [queue, setQueue] = useState<QueuedFile[]>([])
  const [title, setTitle] = useState('')     // single-file mode only
  const [content, setContent] = useState('') // single-file mode only
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const single = queue.length === 1
  const needsContent = single && !queue[0].file.name.match(/\.(txt|md)$/i)
  const pendingCount = queue.filter((q) => q.status === 'pending' || q.status === 'error').length

  // Delete confirmation
  const [deletingId, setDeletingId] = useState<string | null>(null)

  // Preview modal
  const [preview, setPreview] = useState<{ title: string; filename: string; content: string } | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)

  async function handlePreview(doc: Document) {
    const ext = doc.filename.split('.').pop()?.toLowerCase()
    if (!['txt', 'md'].includes(ext ?? '')) return
    setPreviewLoading(true)
    setPreview(null)
    try {
      const res = await client.documentContent(doc.id)
      setPreview(res)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPreviewLoading(false)
    }
  }

  // Usage is optional — older backends (e.g. the self-hosted edition)
  // don't expose /usage, so a failure here must not break the page.
  const fetchUsage = useCallback(async () => {
    try {
      setUsage(await client.usage())
    } catch {
      setUsage(null)
    }
  }, [client])

  const fetchDocs = useCallback(async () => {
    try {
      setError(null)
      const res = await client.listDocuments()
      setDocs(res.documents)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
    fetchUsage()
  }, [client, fetchUsage])

  useEffect(() => { fetchDocs() }, [fetchDocs])

  function addFiles(selected: FileList | File[]) {
    const incoming = Array.from(selected)
    if (incoming.length === 0) return
    setQueue((prev) => {
      // Skip files already queued (same name + size)
      const known = new Set(prev.map((q) => `${q.file.name}_${q.file.size}`))
      const fresh = incoming
        .filter((f) => !known.has(`${f.name}_${f.size}`))
        .map((f): QueuedFile => ({ file: f, status: 'pending' }))
      const next = [...prev, ...fresh]
      // Prefill the title field when this leaves us with exactly one file
      if (next.length === 1) setTitle(next[0].file.name.replace(/\.[^.]+$/, ''))
      return next
    })
    setUploadError(null)
  }

  function removeFromQueue(index: number) {
    setQueue((prev) => prev.filter((_, i) => i !== index))
    setUploadError(null)
  }

  function clearQueue() {
    setQueue([])
    setTitle('')
    setContent('')
    setUploadError(null)
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    setDragOver(false)
    if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files)
  }

  async function handleUpload() {
    if (queue.length === 0 || uploading) return
    setUploading(true)
    setUploadError(null)

    const isSingle = queue.length === 1
    let failures = 0

    // Sequential upload — keeps server load predictable and lets each
    // file report its own status.
    for (let i = 0; i < queue.length; i++) {
      if (queue[i].status === 'done') continue

      try {
        const f = queue[i].file

        // PDF/DOCX carry no plain text, so pull it out in the browser and
        // send it along — the API indexes whatever arrives in `content`.
        let extracted: string | undefined
        let warning: string | undefined

        if (needsExtraction(f.name) && !(isSingle && content)) {
          setQueue((prev) => prev.map((q, idx) =>
            idx === i ? { ...q, status: 'extracting', error: undefined } : q
          ))
          const res = await extractText(f)
          if (res.status === 'ok') extracted = res.text
          else warning = res.message
        }

        setQueue((prev) => prev.map((q, idx) =>
          idx === i ? { ...q, status: 'uploading', error: undefined, warning } : q
        ))

        const doc = await client.uploadDocument(
          f,
          isSingle ? (title || undefined) : f.name.replace(/\.[^.]+$/, ''),
          isSingle ? (content || extracted) : extracted,
        )
        setDocs((prev) => [doc, ...prev])
        setQueue((prev) => prev.map((q, idx) =>
          idx === i ? { ...q, status: 'done', warning } : q
        ))
      } catch (e) {
        failures++
        const msg = (e as Error).message
        setQueue((prev) => prev.map((q, idx) =>
          idx === i ? { ...q, status: 'error', error: msg } : q
        ))
        // A plan limit applies to every remaining file — stop instead of
        // retrying the whole queue against a closed door.
        if (/limit reached/i.test(msg)) {
          setUploadError(msg)
          break
        }
      }
    }

    setUploading(false)
    fetchUsage()

    if (failures === 0) {
      // All good — clear the queue after a brief moment so the user sees the ticks
      setTimeout(() => clearQueue(), 1200)
    } else {
      setUploadError((prev) =>
        prev ?? `${failures} file${failures !== 1 ? 's' : ''} failed. Fix or remove them, then retry.`
      )
    }
  }

  async function handleDelete(id: string) {
    try {
      await client.deleteDocument(id)
      setDocs((prev) => prev.filter((d) => d.id !== id))
      fetchUsage()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <>
    <div className="h-full overflow-y-auto">
      <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">

        {/* Usage card */}
        {usage && (
          <div className="bg-white rounded-xl border border-gray-200 px-5 py-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-gray-900 text-sm">Your plan</h2>
              <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">
                {usage.plan_label}
              </span>
            </div>
            <div className="flex gap-6 flex-wrap">
              <UsageBar label="Documents" metric={usage.documents} unit="documents" />
              <UsageBar label={`Questions (${usage.period})`} metric={usage.queries} unit="questions" />
            </div>
          </div>
        )}

        {/* Upload card */}
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="font-semibold text-gray-900 mb-4">
            Upload Documents
          </h2>

          {/* Drop zone */}
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
              dragOver
                ? 'border-blue-400 bg-blue-50'
                : queue.length > 0
                ? 'border-green-400 bg-green-50'
                : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".txt,.md,.pdf,.docx"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files)
                e.target.value = '' // allow re-selecting the same file
              }}
            />
            <p className="text-gray-500 text-sm">
              {queue.length > 0
                ? <>Drop more files or <span className="text-blue-600 font-medium">browse</span></>
                : <>Drop files here or <span className="text-blue-600 font-medium">browse</span></>}
            </p>
            <p className="text-xs text-gray-400 mt-1">
              Multiple files supported · TXT, MD, PDF, DOCX — all indexed automatically
            </p>
          </div>

          {/* Queue */}
          {queue.length > 0 && (
            <div className="mt-4 space-y-3">

              <div className="border border-gray-200 rounded-lg divide-y divide-gray-100">
                {queue.map((q, i) => (
                  <div key={`${q.file.name}_${i}`} className="flex items-center gap-3 px-3 py-2">
                    <span className="shrink-0 w-5 text-center">
                      {q.status === 'done' ? (
                        q.warning ? <span className="text-amber-500" title={q.warning}>!</span>
                                  : <span className="text-green-600">✓</span>
                      ) : q.status === 'error' ? <span className="text-red-500">✕</span>
                        : q.status === 'uploading' || q.status === 'extracting' ? (
                          <svg className="animate-spin h-3.5 w-3.5 text-blue-600 inline" viewBox="0 0 24 24" fill="none">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                          </svg>
                        ) : <span className="text-gray-300">•</span>}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm truncate ${q.status === 'error' ? 'text-red-600' : 'text-gray-700'}`}>
                        {q.file.name}
                        {q.status === 'extracting' && (
                          <span className="text-xs text-blue-600 ml-2">reading text…</span>
                        )}
                      </p>
                      {q.error && <p className="text-xs text-red-500 truncate">{q.error}</p>}
                      {q.warning && !q.error && (
                        <p className="text-xs text-amber-700 leading-snug mt-0.5">{q.warning}</p>
                      )}
                    </div>
                    <span className="text-xs text-gray-400 shrink-0">{formatBytes(q.file.size)}</span>
                    {!uploading && q.status !== 'done' && (
                      <button
                        onClick={() => removeFromQueue(i)}
                        className="text-gray-300 hover:text-red-400 shrink-0 text-sm"
                        title="Remove from queue"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Title + pasted text — single file only */}
              {single && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Title</label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  {needsContent && (
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Paste extracted text{' '}
                        <span className="font-normal text-gray-400">(required for PDF/DOCX to be indexed now)</span>
                      </label>
                      <textarea
                        value={content}
                        onChange={(e) => setContent(e.target.value)}
                        rows={6}
                        placeholder="Paste the document's plain text here. Without it the file is stored but not searchable until text is provided."
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
                      />
                    </div>
                  )}
                </>
              )}

              {/* PDF/DOCX are read in the browser before upload */}
              {queue.some((q) => needsExtraction(q.file.name)) && (
                <p className="text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
                  Text is read from PDF and DOCX files in your browser before upload.
                  Scanned PDFs without a text layer can't be indexed — they need OCR first.
                </p>
              )}

              {uploadError && <p className="text-sm text-red-600">{uploadError}</p>}

              <div className="flex justify-end items-center gap-3">
                {!uploading && (
                  <button
                    onClick={clearQueue}
                    className="text-sm text-gray-400 hover:text-gray-600 px-2 py-2"
                  >
                    Clear all
                  </button>
                )}
                <button
                  onClick={handleUpload}
                  disabled={uploading || pendingCount === 0}
                  className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  {uploading && (
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                    </svg>
                  )}
                  {uploading
                    ? `Uploading ${queue.filter((q) => q.status === 'done').length + 1} of ${queue.length}…`
                    : queue.length > 1
                    ? `Upload & Index ${pendingCount} files`
                    : 'Upload & Index'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Documents list */}
        <div className="bg-white rounded-xl border border-gray-200">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
            <h2 className="font-semibold text-gray-900">Documents</h2>
            <button onClick={fetchDocs} className="text-sm text-gray-400 hover:text-gray-600">↻ Refresh</button>
          </div>

          {loading ? (
            <div className="py-12 text-center text-gray-400 text-sm">Loading…</div>
          ) : error ? (
            <div className="py-8 text-center text-red-500 text-sm">{error}</div>
          ) : docs.length === 0 ? (
            <div className="py-12 text-center text-gray-400 text-sm">No documents yet. Upload one above.</div>
          ) : (
            <div className="divide-y divide-gray-100">
              {docs.map((doc) => (
                <div key={doc.id} className="px-5 py-4 flex items-center gap-4">
                  <div className="flex-1 min-w-0">
                    {['txt', 'md'].includes(doc.filename.split('.').pop()?.toLowerCase() ?? '') ? (
                      <button
                        onClick={() => handlePreview(doc)}
                        className="font-medium text-blue-600 hover:text-blue-800 hover:underline truncate text-left block w-full"
                      >
                        {doc.title}
                      </button>
                    ) : (
                      <p className="font-medium text-gray-900 truncate">{doc.title}</p>
                    )}
                    <p className="text-xs text-gray-400 mt-0.5">
                      {doc.filename} · {formatBytes(doc.size_bytes)} · {formatDate(doc.created_at)}
                    </p>
                  </div>
                  <div className="shrink-0 flex items-center gap-3">
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${STATUS_STYLES[doc.status] ?? 'bg-gray-100 text-gray-600'}`}>
                      {doc.status}
                    </span>
                    {doc.status === 'indexed' && (
                      <span className="text-xs text-gray-400">{doc.chunk_count} chunks</span>
                    )}
                    {deletingId === doc.id ? (
                      <div className="flex items-center gap-2 text-sm">
                        <span className="text-gray-500">Delete?</span>
                        <button onClick={() => handleDelete(doc.id)} className="text-red-600 font-medium hover:text-red-700">Yes</button>
                        <button onClick={() => setDeletingId(null)} className="text-gray-400 hover:text-gray-600">No</button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setDeletingId(doc.id)}
                        className="text-gray-300 hover:text-red-400 transition-colors"
                        title="Delete document"
                      >
                        🗑
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>

    {/* Preview modal */}
    {(previewLoading || preview) && (
      <div
        className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
        onClick={() => { setPreview(null); setPreviewLoading(false) }}
      >
        <div
          className="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[80vh] flex flex-col"
          onClick={e => e.stopPropagation()}
        >
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 shrink-0">
            <div>
              <h3 className="font-semibold text-gray-900">{preview?.title ?? 'Loading…'}</h3>
              {preview && <p className="text-xs text-gray-400 mt-0.5">{preview.filename}</p>}
            </div>
            <button
              onClick={() => { setPreview(null); setPreviewLoading(false) }}
              className="text-gray-400 hover:text-gray-600 text-2xl leading-none"
            >
              ×
            </button>
          </div>
          <div className="overflow-y-auto p-6">
            {previewLoading ? (
              <p className="text-sm text-gray-400 text-center py-8">Loading…</p>
            ) : (
              <pre className="text-sm text-gray-700 whitespace-pre-wrap font-mono leading-relaxed">
                {preview?.content}
              </pre>
            )}
          </div>
        </div>
      </div>
    )}
    </>
  )
}
