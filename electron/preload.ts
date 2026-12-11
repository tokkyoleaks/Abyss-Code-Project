import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  AgentEvent,
  BrowserState,
  ApprovalDecision,
  Chat,
  ChatMode,
  ChatSummary,
  LocalTune,
  ModelInfo,
  PluginInfo,
  PluginInstallResult,
  SendInput,
  Settings,
  SettingsView,
} from '../shared/types'

const invoke = <T>(channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args) as Promise<T>

function listen<T>(channel: string, cb: (payload: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, payload: T) => cb(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api = {
  platform: process.platform,
  window: {
    minimize: () => invoke<void>('win:minimize'),
    toggleMaximize: () => invoke<void>('win:toggle-maximize'),
    close: () => invoke<void>('win:close'),
    isMaximized: () => invoke<boolean>('win:is-maximized'),
    onState: (cb: (state: { maximized: boolean }) => void) => listen('win:state', cb),
  },
  settings: {
    get: () => invoke<SettingsView>('settings:get'),
    update: (patch: Partial<Settings>) => invoke<SettingsView>('settings:update', patch),
  },
  key: {
    set: (key: string) => invoke<{ ok: boolean; error?: string; settings?: SettingsView }>('key:set', key),
    clear: () => invoke<SettingsView>('key:clear'),
  },
  models: {
    list: () => invoke<ModelInfo[]>('models:list'),
  },
  workspace: {
    pick: () => invoke<SettingsView>('workspace:pick'),
    open: (dir?: string) => invoke<string>('workspace:open', dir),
  },
  library: {
    info: () => invoke<{ path: string }>('library:info'),
    pick: () => invoke<SettingsView>('library:pick'),
  },
  skills: {
    add: () => invoke<SettingsView>('skills:add'),
    setEnabled: (id: string, enabled: boolean) => invoke<SettingsView>('skills:set-enabled', id, enabled),
    remove: (id: string) => invoke<SettingsView>('skills:remove', id),
  },
  pc: {
    info: () => invoke<{ ramGb: number; cpu: string; vramGb: number | null; gpu: string | null; path: string; bytes: number; tune: LocalTune | null }>('pc:info'),
    optimize: () => invoke<SettingsView>('pc:optimize'),
    clearCache: () => invoke<{ bytes: number }>('pc:clear-cache'),
  },
  update: {
    check: () => invoke<{ behind: boolean; local: string; remote: string; message: string }>('update:check'),
    install: () => invoke<void>('update:install'),
  },
  chats: {
    list: () => invoke<ChatSummary[]>('chats:list'),
    get: (id: string) => invoke<Chat | null>('chats:get', id),
    create: (mode: ChatMode = 'chat') => invoke<Chat>('chats:create', mode),
    remove: (id: string) => invoke<ChatSummary[]>('chats:delete', id),
    rename: (id: string, title: string) => invoke<Chat | null>('chats:rename', id, title),
  },
  agent: {
    send: (chatId: string, input: SendInput) => invoke<{ ok: boolean; error?: string }>('agent:send', chatId, input),
    stop: (chatId: string) => invoke<void>('agent:stop', chatId),
    approve: (requestId: string, decision: ApprovalDecision) => invoke<void>('agent:approve', requestId, decision),
    onEvent: (cb: (event: AgentEvent) => void) => listen('agent:event', cb),
  },
  plugins: {
    list: () => invoke<PluginInfo[]>('plugins:list'),
    errors: () => invoke<{ file: string; error: string }[]>('plugins:errors'),
    setEnabled: (id: string, enabled: boolean) => invoke<PluginInfo[]>('plugins:set-enabled', id, enabled),
    install: (code: string) => invoke<PluginInstallResult>('plugins:install', code),
    importFile: () => invoke<PluginInstallResult | null>('plugins:import'),
    remove: (id: string) => invoke<PluginInfo[]>('plugins:remove', id),
    openFolder: () => invoke<string>('plugins:open-folder'),
    autoprompt: () => invoke<string>('plugins:autoprompt'),
  },
  browser: {
    setBounds: (bounds: { x: number; y: number; width: number; height: number }) => invoke<void>('browser:set-bounds', bounds),
    hide: () => invoke<void>('browser:hide'),
    navigate: (input: string) => invoke<boolean>('browser:navigate', input),
    go: (direction: 'back' | 'forward' | 'reload' | 'blank') => invoke<void>('browser:go', direction),
    state: () => invoke<BrowserState>('browser:state'),
    openExternal: () => invoke<void>('browser:external'),
    onState: (cb: (state: BrowserState) => void) => listen('browser:state', cb),
    onOpen: (cb: () => void) => listen('browser:open', cb),
  },
  prompts: {
    quick: () => invoke<string>('prompt:quick'),
  },
  app: {
    info: () => invoke<{ version: string; userData: string }>('app:info'),
    openExternal: (url: string) => invoke<void>('app:open-external', url),
  },
}

export type AbyssApi = typeof api

contextBridge.exposeInMainWorld('abyss', api)
