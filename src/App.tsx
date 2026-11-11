import { useState, useEffect } from 'react'
import type { Config } from './types'
import { ApiClient } from './api'
import AdminView from './components/AdminView'
import ChatView from './components/ChatView'
import GraphView from './components/GraphView'

type Tab = 'chat' | 'admin' | 'graph'

const STORAGE_KEY = 'faq_assistant_config'

// Build-time configuration (per-client deployments).
// Set VITE_API_URL and VITE_API_KEY in the build environment — the app then
// works immediately with no Settings dialog. Left unset, the app falls back to
// the manual Settings flow (useful for development and demos).
const BUILD_API_URL     = (import.meta.env.VITE_API_URL     ?? '').trim()
const BUILD_API_KEY     = (import.meta.env.VITE_API_KEY     ?? '').trim()
const BUILD_CLIENT_NAME = (import.meta.env.VITE_CLIENT_NAME ?? '').trim()
const IS_MANAGED        = Boolean(BUILD_API_URL && BUILD_API_KEY)

const APP_TITLE = BUILD_CLIENT_NAME
  ? `${BUILD_CLIENT_NAME} — FAQ Assistant`
  : 'FAQ Assistant'

function loadConfig(): Config {
  // A managed build always uses its baked-in configuration
  if (IS_MANAGED) return { apiUrl: BUILD_API_URL, apiKey: BUILD_API_KEY }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return JSON.parse(raw) as Config
  } catch {}
  return { apiUrl: '', apiKey: '' }
}

function saveConfig(cfg: Config) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg))
}

export default function App() {
  const [tab, setTab] = useState<Tab>('chat')
  const [config, setConfig] = useState<Config>(loadConfig)
  const [showSettings, setShowSettings] = useState(false)
  const [draft, setDraft] = useState<Config>(config)

  // Show settings on first load if not configured (never in managed builds)
  useEffect(() => {
    if (!IS_MANAGED && (!config.apiUrl || !config.apiKey)) setShowSettings(true)
  }, [])

  useEffect(() => { document.title = APP_TITLE }, [])

  const isConfigured = Boolean(config.apiUrl && config.apiKey)
  const client = isConfigured ? new ApiClient(config) : null

  function applySettings() {
    const trimmed = {
      apiUrl: draft.apiUrl.replace(/[^\x20-\x7E]/g, '').trim(),
      apiKey: draft.apiKey.replace(/[^\x20-\x7E]/g, '').trim(),
    }
    setConfig(trimmed)
    saveConfig(trimmed)
    setShowSettings(false)
  }

  return (
    <div className="flex flex-col h-screen">
      {/* Top nav */}
      <nav className="bg-white border-b border-gray-200 px-4 py-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-6">
          <span className="font-semibold text-gray-900 tracking-tight">
            {BUILD_CLIENT_NAME || 'FAQ Assistant'}
          </span>
          <div className="flex gap-1">
            {(['chat', 'admin', 'graph'] as Tab[]).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  tab === t
                    ? 'bg-blue-600 text-white'
                    : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                {t === 'chat' ? '💬 Chat' : t === 'admin' ? '📂 Documents' : '🕸 Graph'}
              </button>
            ))}
          </div>
        </div>
        {!IS_MANAGED && (
          <button
            onClick={() => { setDraft(config); setShowSettings(true) }}
            className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1.5 px-2 py-1.5 rounded hover:bg-gray-100"
          >
            ⚙️ Settings
          </button>
        )}
      </nav>

      {/* Main content */}
      <main className="flex-1 overflow-hidden">
        {!isConfigured ? (
          <div className="flex items-center justify-center h-full text-gray-500">
            <div className="text-center">
              <p className="text-lg font-medium mb-1">Not configured</p>
              <p className="text-sm">Open Settings and enter your API URL and API key.</p>
            </div>
          </div>
        ) : (
          <>
            {/* Chat stays mounted (just hidden) so the conversation survives tab switches.
                The key resets it when the API URL or key changes. */}
            <div className={tab === 'chat' ? 'h-full' : 'hidden'}>
              <ChatView key={config.apiUrl + config.apiKey} client={client!} />
            </div>
            {tab === 'admin' && <AdminView client={client!} />}
            {tab === 'graph' && <GraphView client={client!} />}
          </>
        )}
      </main>

      {/* Settings modal */}
      {showSettings && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6">
            <h2 className="text-lg font-semibold mb-4">Settings</h2>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Worker API URL
                </label>
                <input
                  type="url"
                  value={draft.apiUrl}
                  onChange={(e) => setDraft((d) => ({ ...d, apiUrl: e.target.value }))}
                  placeholder="https://kb-ingest.xxx.workers.dev"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  API Key
                </label>
                <input
                  type="password"
                  value={draft.apiKey}
                  onChange={(e) => setDraft((d) => ({ ...d, apiKey: e.target.value }))}
                  placeholder="32-character hex key from POST /admin/tenants"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6">
              {isConfigured && (
                <button
                  onClick={() => setShowSettings(false)}
                  className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg"
                >
                  Cancel
                </button>
              )}
              <button
                onClick={applySettings}
                disabled={!draft.apiUrl || !draft.apiKey}
                className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
