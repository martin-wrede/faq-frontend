import { useState, useCallback, useEffect, useRef } from 'react'
import type { ApiClient } from '../api'

interface PreviewData {
  title: string
  filename: string
  /** Text of a TXT/MD document */
  content?: string
  /** Object URL of a PDF, shown in an embedded viewer */
  pdfUrl?: string
}

/** State + loader for the original-document modal, shared by the Documents and Chat tabs. */
export function useDocPreview(client: ApiClient) {
  const [preview, setPreview] = useState<PreviewData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const objectUrl = useRef<string | null>(null)

  const releaseUrl = useCallback(() => {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    objectUrl.current = null
  }, [])

  useEffect(() => releaseUrl, [releaseUrl])

  /** `label` is only used for the PDF/DOCX fallback, where the server sends no title. */
  const open = useCallback(
    async (docId: string, label = 'Document') => {
      releaseUrl()
      setLoading(true)
      setPreview(null)
      setError(null)
      try {
        try {
          setPreview(await client.documentContent(docId))
          return
        } catch (e) {
          // TXT/MD have a text preview; everything else falls through to the original file.
          if (!(e as Error).message.startsWith('Preview not available')) throw e
        }

        const blob = await client.documentFile(docId)
        if (blob.type === 'application/pdf') {
          objectUrl.current = URL.createObjectURL(blob)
          setPreview({ title: label, filename: 'PDF', pdfUrl: objectUrl.current })
        } else {
          // No in-browser viewer (e.g. DOCX): hand it to the browser as a download.
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = label
          a.click()
          setTimeout(() => URL.revokeObjectURL(url), 10_000)
        }
      } catch (e) {
        const msg = (e as Error).message
        setError(
          msg === 'Document not found'
            ? 'This document no longer exists. It was probably deleted or re-uploaded.'
            : msg,
        )
      } finally {
        setLoading(false)
      }
    },
    [client, releaseUrl],
  )

  const close = useCallback(() => {
    releaseUrl()
    setPreview(null)
    setLoading(false)
    setError(null)
  }, [releaseUrl])

  return { preview, loading, error, open, close }
}

interface ModalProps {
  preview: PreviewData | null
  loading: boolean
  error: string | null
  onClose: () => void
}

export function DocPreviewModal({ preview, loading, error, onClose }: ModalProps) {
  if (!loading && !preview && !error) return null

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className={`bg-white rounded-xl shadow-2xl w-full max-w-3xl flex flex-col ${
          preview?.pdfUrl ? 'h-[85vh]' : 'max-h-[80vh]'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 shrink-0">
          <div>
            <h3 className="font-semibold text-gray-900">
              {preview?.title ?? (error ? 'Could not open document' : 'Loading…')}
            </h3>
            {preview && <p className="text-xs text-gray-400 mt-0.5">{preview.filename}</p>}
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-2xl leading-none"
          >
            ×
          </button>
        </div>
        {preview?.pdfUrl ? (
          <iframe src={preview.pdfUrl} title={preview.title} className="flex-1 w-full rounded-b-xl" />
        ) : (
          <div className="overflow-y-auto p-6">
            {loading ? (
              <p className="text-sm text-gray-400 text-center py-8">Loading…</p>
            ) : error ? (
              <p className="text-sm text-red-500 text-center py-8">{error}</p>
            ) : (
              <pre className="text-sm text-gray-700 whitespace-pre-wrap font-mono leading-relaxed">
                {preview?.content}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
