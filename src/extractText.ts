// Client-side text extraction for PDF and DOCX.
//
// The API already accepts an optional `content` field alongside the file, so
// extracting here means no server CPU cost and identical behaviour against
// both the hosted worker and a self-hosted instance.

// pdf.js and mammoth are loaded on demand, so visitors who never upload a
// PDF or DOCX don't pay for them in the initial bundle.
let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null

async function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const pdfjs = await import('pdfjs-dist')
      const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
      // Vite resolves the worker to a local asset — no CDN dependency at runtime.
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
      return pdfjs
    })()
  }
  return pdfjsPromise
}

export type ExtractStatus = 'ok' | 'empty' | 'unsupported' | 'failed'

export interface ExtractResult {
  status: ExtractStatus
  text: string
  /** Human-readable reason when status is not 'ok' */
  message?: string
  pages?: number
}

export function needsExtraction(filename: string): boolean {
  return /\.(pdf|docx)$/i.test(filename)
}

/** Text layer of a PDF, page by page. Scanned PDFs yield nothing. */
async function extractPdf(file: File): Promise<ExtractResult> {
  const pdfjs = await loadPdfjs()
  const buf = await file.arrayBuffer()
  const doc = await pdfjs.getDocument({ data: buf }).promise

  const parts: string[] = []
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const content = await page.getTextContent()
    const pageText = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (pageText) parts.push(pageText)
  }
  await doc.destroy()

  const text = parts.join('\n\n')
  if (text.trim().length < 50) {
    return {
      status: 'empty',
      text: '',
      pages: doc.numPages,
      message:
        'No text found — this looks like a scanned PDF (images, not text). ' +
        'It will be stored but not searchable. Use an OCR tool first, or paste the text manually.',
    }
  }
  return { status: 'ok', text, pages: doc.numPages }
}

async function extractDocx(file: File): Promise<ExtractResult> {
  const mammoth = await import('mammoth')
  const buf = await file.arrayBuffer()
  const { value } = await mammoth.extractRawText({ arrayBuffer: buf })
  const text = (value ?? '').replace(/\n{3,}/g, '\n\n').trim()

  if (text.length < 50) {
    return {
      status: 'empty',
      text: '',
      message: 'No readable text found in this document.',
    }
  }
  return { status: 'ok', text }
}

export async function extractText(file: File): Promise<ExtractResult> {
  const ext = file.name.split('.').pop()?.toLowerCase()
  try {
    if (ext === 'pdf') return await extractPdf(file)
    if (ext === 'docx') return await extractDocx(file)
    return { status: 'unsupported', text: '' }
  } catch (e) {
    return {
      status: 'failed',
      text: '',
      message: `Could not read this file: ${(e as Error).message}`,
    }
  }
}
