/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** API base URL for a managed client build, e.g. https://api.leverageloop.io */
  readonly VITE_API_URL?: string
  /** Tenant API key for a managed client build */
  readonly VITE_API_KEY?: string
  /** Client name shown in the header and browser tab, e.g. "Acme GmbH" */
  readonly VITE_CLIENT_NAME?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
