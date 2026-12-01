/// <reference types="vite/client" />

declare const __COMPONENT__: 'side' | 'record' | 'global'

interface ImportMetaEnv {
  readonly VITE_FORMY_API_BASE: string
  readonly VITE_FORMY_APP_URL: string
  readonly VITE_FIREBERRY_SAMPLE_ONLY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
