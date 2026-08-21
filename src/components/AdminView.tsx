import { useState, useEffect, useRef, useCallback } from 'react'
import type { ApiClient } from '../api'
import type { Document } from '../types'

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

export default function AdminView({ client }: Props) {
  const [docs, setDocs] = useState<Document[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Upload state
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [showContentField, setShowContentField] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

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
  }, [client])

  useEffect(() => { fetchDocs() }, [fetchDocs])

  function handleFileSelect(selected: File) {
    setFile(selected)
    setTitle(selected.name.replace(/\.[^.]+$/, ''))
    const needsContent = !selected.name.match(/\.(txt|md)$/i)
    setShowContentField(needsContent)
    setContent('')
    setUploadError(null)
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    setDragOver(false)
    const f = e.dataTransfer.files[0]
    if (f) handleFileSelect(f)
  }

  async function handleUpload() {
    if (!file) return
    setUploading(true)
    setUploadError(null)
    try {
      const doc = await client.uploadDocument(file, title || undefined, content || undefined)
      setDocs((prev) => [doc, ...prev])
      setFile(null)
      setTitle('')
      setContent('')
      setShowContentField(false)
    } catch (e) {
      setUploadError((e as Error).message)
    } finally {
      setUploading(false)
    }
  }

  async function handleDelete(id: string) {
    try {
      await client.deleteDocument(id)
      setDocs((prev) => prev.filter((d) => d.id !== id))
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

        {/* Upload card */}
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="font-semibold text-gray-900 mb-4">Upload Document</h2>

          {/* Drop zone */}
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
              dragOver
                ? 'border-blue-400 bg-blue-50'
                : file
                ? 'border-green-400 bg-green-50'
                : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,.pdf,.docx"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFileSelect(f) }}
            />
            {file ? (
              <div>
                <p className="font-medium text-green-700">{file.name}</p>
                <p className="text-sm text-gray-500 mt-0.5">{formatBytes(file.size)}</p>
                <button
                  onClick={(e) => { e.stopPropagation(); setFile(null); setContent(''); setShowContentField(false) }}
                  className="text-xs text-gray-400 hover:text-gray-600 mt-1"
                >
                  Remove
                </button>
              </div>
            ) : (
              <div>
                <p className="text-gray-500 text-sm">Drop a file here or <span className="text-blue-600 font-medium">browse</span></p>
                <p className="text-xs text-gray-400 mt-1">TXT, MD (auto-indexed) · PDF, DOCX (paste text below)</p>
              </div>
            )}
          </div>

          {file && (
            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Title</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {showContentField && (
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

              {uploadError && (
                <p className="text-sm text-red-600">{uploadError}</p>
              )}

              <div className="flex justify-end">
                <button
                  onClick={handleUpload}
                  disabled={uploading}
                  className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  {uploading && (
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                    </svg>
                  )}
                  {uploading ? 'Uploading…' : 'Upload & Index'}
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
