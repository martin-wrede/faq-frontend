export interface Config {
  apiUrl: string
  apiKey: string
}

export type DocStatus = 'indexed' | 'indexing' | 'pending_extraction' | 'pending' | 'error'

export interface Document {
  id: string
  title: string
  filename: string
  mime_type: string
  size_bytes: number
  status: DocStatus
  chunk_count: number
  created_at: string
}

export interface Source {
  doc_id: string
  doc_title: string
  score: number
  excerpt: string
  match_type?: 'exact' | 'semantic'
}

export interface UsageMetric {
  used: number
  /** null means unlimited */
  max: number | null
  percent: number | null
}

export interface Usage {
  plan: string
  plan_label: string
  period: string
  documents: UsageMetric
  queries: UsageMetric
  uploads_this_month: number
  chunks_this_month: number
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  sources?: Source[]
  latency_ms?: number
  feedback?: 1 | -1 | null
}
