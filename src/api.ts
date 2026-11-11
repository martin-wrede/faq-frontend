import type { Config, Document, Source, Usage } from './types'

export class ApiClient {
  private baseUrl: string
  private apiKey: string

  constructor(config: Config) {
    this.baseUrl = config.apiUrl.replace(/\/$/, '').trim()
    // Strip any non-ASCII characters that can sneak in from terminal copy-paste
    this.apiKey = config.apiKey.replace(/[^\x20-\x7E]/g, '').trim()
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        ...init?.headers,
      },
    })
    const data = await res.json()
    if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`)
    return data as T
  }

  listDocuments(): Promise<{ documents: Document[] }> {
    return this.request('/documents')
  }

  uploadDocument(file: File, title?: string, content?: string): Promise<Document> {
    const form = new FormData()
    form.append('file', file)
    if (title) form.append('title', title)
    if (content) form.append('content', content)
    return this.request('/upload', { method: 'POST', body: form })
  }

  deleteDocument(id: string): Promise<{ success: boolean }> {
    return this.request(`/documents/${id}`, { method: 'DELETE' })
  }

  query(
    question: string,
    sessionId?: string,
  ): Promise<{
    session_id: string
    message_id: string
    answer: string
    sources: Source[]
    latency_ms: number
  }> {
    return this.request('/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, session_id: sessionId }),
    })
  }

  usage(): Promise<Usage> {
    return this.request('/usage')
  }

  documentContent(id: string): Promise<{ content: string; title: string; filename: string }> {
    return this.request(`/documents/${id}/content`)
  }

  /** The original uploaded file (PDF, DOCX, …) as a Blob. */
  async documentFile(id: string): Promise<Blob> {
    const res = await fetch(`${this.baseUrl}/documents/${id}/file`, {
      headers: { Authorization: `Bearer ${this.apiKey}` },
    })
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      throw new Error(data.error ?? `HTTP ${res.status}`)
    }
    return res.blob()
  }

  graph(threshold = 0.4): Promise<{
    nodes: Array<{ id: string; title: string; chunks: number }>
    edges: Array<{ source: string; target: string; similarity: number }>
    threshold: number
  }> {
    return this.request(`/documents/graph?threshold=${threshold}`)
  }

  feedback(messageId: string, rating: 1 | -1, comment?: string): Promise<{ success: boolean }> {
    return this.request('/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message_id: messageId, rating, comment }),
    })
  }
}
