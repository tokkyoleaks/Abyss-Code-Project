/// <reference types="vite/client" />
import type { AbyssApi } from '../electron/preload'

declare global {
  interface Window {
    abyss: AbyssApi
  }
  const __APP_VERSION__: string
}

export {}
