import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, protocol, session, shell, type IpcMainInvokeEvent } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { AgentEvent, ApprovalDecision, ChatMode, ModelInfo, SendInput, Settings } from '../shared/types'
import * as agent from './agent'
import { closeMcp } from './mcp'
import { attachBrowser, browserGo, browserNavigate, browserOpenExternal, browserState, destroyBrowser, hideBrowser, showBrowser } from './browser'
import * as chats from './chats'
import { ApiError, listModels } from './deepseek'
import { tr } from './i18n'
import { libraryRoot } from './library'
import { stopLocal } from './local'
import { cacheInfo, clearCache, detectPc, optimizeForThisPc } from './pc'
import { addSkillsFrom, ensureBundledSkills, removeSkill, setSkillEnabled } from './skills'
import { buildCatalog } from './models'
import { APP_ROOT, isDev, logLine, RESOURCES, userPath } from './paths'
import {
  installPlugin,
  pluginInfo,
  pluginLoadErrors,
  plugins,
  reloadPlugins,
  removePlugin,
  setPluginEnabled,
  userPluginDir,
} from './plugins'
import { buildPluginAutoprompt, quickPrompt } from './prompts'
import { hardenSession, hardenWindow, isAllowedExternal, refuseDebugLaunch } from './security'
import { getApiKey, getSettings, setApiKey, settingsView, updateSettings, workspaceOf } from './settings'
import { stopAllBackground } from './tools'
import { checkForUpdate, installUpdate } from './update'

// Automated tests of the unpackaged app: isolated profile, and a window that
// stays hidden so it cannot be clicked by accident while the test drives it.
if (isDev && process.env.ABYSS_USER_DATA) app.setPath('userData', process.env.ABYSS_USER_DATA)
const HIDDEN_WINDOW = isDev && process.env.ABYSS_HIDE_WINDOW === '1'

const APP_ID = 'com.tokkyo.abysscode'
let mainWindow: BrowserWindow | null = null
let discoveredModels: string[] = []

// The interface is served from abyss://app/ instead of file://, so the
// file-protocol fuse can stay off and the CSP's 'self' means only the app.
const SCHEME = 'abyss'
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json',
}
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
])

function serveInterface(): void {
  const root = path.join(APP_ROOT, 'dist')
  protocol.handle(SCHEME, async request => {
    const url = new URL(request.url)
    const file = path.normalize(path.join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)))
    if (url.host !== 'app' || !file.startsWith(root + path.sep)) return new Response('Not found', { status: 404 })
    try {
      const body = await fs.promises.readFile(file)
      return new Response(body, { headers: { 'content-type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream' } })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

function iconPath(logo: number): string {
  return path.join(RESOURCES, 'icons', `icon${logo}.png`)
}

function send(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload)
}

const emit = (event: AgentEvent) => send('agent:event', event)

function createWindow(): void {
  const settings = getSettings()
  mainWindow = new BrowserWindow({
    title: 'AbyssCode',
    icon: nativeImage.createFromPath(iconPath(settings.logo)),
    width: 1320,
    height: 840,
    minWidth: 980,
    minHeight: 640,
    show: false,
    frame: false,
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(APP_ROOT, 'dist-electron', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: isDev,
      spellcheck: false,
      backgroundThrottling: !HIDDEN_WINDOW,
    },
  })
  hardenWindow(mainWindow)

  mainWindow.once('ready-to-show', () => {
    if (!HIDDEN_WINDOW) return mainWindow?.show()
    // Off-screen and out of the taskbar: it still paints, so tests can take screenshots.
    mainWindow?.setSkipTaskbar(true)
    mainWindow?.setPosition(-20_000, -20_000)
    mainWindow?.showInactive()
  })
  const sendState = () => send('win:state', { maximized: mainWindow?.isMaximized() ?? false })
  mainWindow.on('maximize', sendState)
  mainWindow.on('unmaximize', sendState)
  mainWindow.on('closed', () => { mainWindow = null })

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    void mainWindow.loadURL(`${SCHEME}://app/index.html`)
  }
}

/** Only the app's own window may call into the main process. */
function trusted(event: IpcMainInvokeEvent): boolean {
  return Boolean(mainWindow) && event.sender === mainWindow!.webContents
}

function handle<A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!trusted(event)) throw new Error('Origen no permitido')
    return fn(...(args as A))
  })
}

async function refreshModels(): Promise<ModelInfo[]> {
  const key = getApiKey()
  if (key) {
    try {
      discoveredModels = await listModels(key)
    } catch {
      // keep the last list; the known catalog is always available
    }
  }
  return buildCatalog(discoveredModels, getSettings().model)
}

function registerIpc(): void {
  // window
  handle('win:minimize', () => mainWindow?.minimize())
  handle('win:toggle-maximize', () => {
    if (!mainWindow) return
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
  })
  handle('win:close', () => mainWindow?.close())
  handle('win:is-maximized', () => mainWindow?.isMaximized() ?? false)

  // embedded browser (DuckDuckGo), drawn over the right-hand panel
  handle('browser:set-bounds', (bounds: { x: number; y: number; width: number; height: number }) => {
    if (!bounds || typeof bounds.x !== 'number') return
    showBrowser(bounds)
  })
  handle('browser:hide', () => hideBrowser())
  handle('browser:navigate', (input: string) => browserNavigate(String(input ?? '')))
  handle('browser:go', (direction: 'back' | 'forward' | 'reload' | 'blank') => {
    if (direction === 'back' || direction === 'forward' || direction === 'reload' || direction === 'blank') browserGo(direction)
  })
  handle('browser:state', () => browserState())
  handle('browser:external', () => browserOpenExternal())

  // settings
  handle('settings:get', () => settingsView())
  handle('settings:update', async (patch: Partial<Settings>) => {
    const allowed: (keyof Settings)[] = ['language', 'logo', 'model', 'effort', 'access']
    const clean = Object.fromEntries(Object.entries(patch ?? {}).filter(([k]) => allowed.includes(k as keyof Settings)))
    const before = getSettings()
    updateSettings(clean)
    const after = getSettings()
    if (after.logo !== before.logo) mainWindow?.setIcon(nativeImage.createFromPath(iconPath(after.logo)))
    // Plugin load errors are written in the language active when they were read.
    if (after.language !== before.language) await reloadPlugins()
    return settingsView()
  })

  handle('library:pick', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, { properties: ['openDirectory'] })
    if (result.canceled || !result.filePaths[0]) return settingsView()
    if (!fs.existsSync(path.join(result.filePaths[0], 'catalog.json'))) return settingsView()
    updateSettings({ libraryPath: result.filePaths[0] })
    return settingsView()
  })
  handle('library:info', () => ({ path: libraryRoot() }))

  handle('skills:add', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, { properties: ['openDirectory'] })
    if (!result.canceled && result.filePaths[0]) addSkillsFrom(result.filePaths[0])
    return settingsView()
  })
  handle('skills:set-enabled', (id: string, enabled: boolean) => {
    setSkillEnabled(String(id), Boolean(enabled))
    return settingsView()
  })
  handle('skills:remove', (id: string) => {
    removeSkill(String(id))
    return settingsView()
  })

  handle('pc:info', () => ({ ...detectPc(), ...cacheInfo() }))
  handle('pc:optimize', () => {
    optimizeForThisPc()
    return settingsView()
  })
  handle('pc:clear-cache', () => clearCache())
  handle('update:check', () => checkForUpdate())
  handle('update:install', () => installUpdate())

  handle('key:set', async (raw: string) => {
    const key = typeof raw === 'string' ? raw.trim() : ''
    if (!/^[\x21-\x7e]{16,200}$/.test(key)) return { ok: false, error: tr('Esa clave no tiene un formato válido.', 'That key does not have a valid format.') }
    try {
      discoveredModels = await listModels(key)
    } catch (error) {
      // Only a rejected key blocks the connection; a network hiccup should not.
      if (error instanceof ApiError && error.code === 'AUTH') return { ok: false, error: error.message }
    }
    setApiKey(key)
    return { ok: true, settings: settingsView() }
  })
  handle('key:clear', () => {
    setApiKey(null)
    discoveredModels = []
    return settingsView()
  })
  handle('models:list', () => refreshModels())

  // workspace
  handle('workspace:pick', async () => {
    if (!mainWindow) return settingsView()
    const result = await dialog.showOpenDialog(mainWindow, {
      title: tr('Elige la carpeta de trabajo', 'Choose the working folder'),
      defaultPath: workspaceOf(getSettings()),
      properties: ['openDirectory', 'createDirectory'],
    })
    if (!result.canceled && result.filePaths[0]) updateSettings({ workspace: result.filePaths[0] })
    return settingsView()
  })
  handle('workspace:open', (dir?: string) => {
    const target = typeof dir === 'string' && dir ? dir : workspaceOf(getSettings())
    fs.mkdirSync(target, { recursive: true })
    return shell.openPath(target)
  })

  // chats
  handle('chats:list', () => chats.listChats())
  handle('chats:get', (id: string) => chats.load(id))
  handle('chats:create', (mode: ChatMode) => chats.create(mode === 'build-plugin' ? 'build-plugin' : 'chat', workspaceOf(getSettings())))
  handle('chats:delete', (id: string) => {
    agent.stop(id)
    chats.remove(id)
    return chats.listChats()
  })
  handle('chats:rename', (id: string, title: string) => chats.rename(id, String(title ?? '')))

  // agent
  handle('agent:send', (chatId: string, input: SendInput) => {
    if (agent.isBusy(chatId)) return { ok: false, error: tr('Este chat ya está trabajando.', 'This chat is already working.') }
    agent.send(chatId, input, emit).catch(error => {
      emit({ type: 'notice', chatId, notice: { type: 'error', afterIndex: Number.MAX_SAFE_INTEGER, message: (error as Error).message } })
    })
    return { ok: true }
  })
  handle('agent:stop', (chatId: string) => agent.stop(chatId))
  handle('agent:approve', (requestId: string, decision: ApprovalDecision) => {
    if (decision === 'allow' || decision === 'allow-chat' || decision === 'deny') agent.approve(requestId, decision)
  })

  // plugins
  handle('plugins:list', () => plugins().map(pluginInfo))
  handle('plugins:errors', () => pluginLoadErrors())
  handle('plugins:set-enabled', (id: string, enabled: boolean) => {
    setPluginEnabled(id, Boolean(enabled))
    return plugins().map(pluginInfo)
  })
  handle('plugins:install', (code: string) => installPlugin(String(code ?? '')))
  handle('plugins:import', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      title: tr('Cargar plugin de AbyssCode', 'Load AbyssCode plugin'),
      filters: [{ name: tr('Plugin de AbyssCode', 'AbyssCode plugin'), extensions: ['lua'] }],
      properties: ['openFile'],
    })
    if (result.canceled || !result.filePaths[0]) return null
    return installPlugin(fs.readFileSync(result.filePaths[0], 'utf8'))
  })
  handle('plugins:remove', async (id: string) => {
    await removePlugin(id)
    return plugins().map(pluginInfo)
  })
  handle('plugins:open-folder', () => shell.openPath(userPluginDir()))
  handle('plugins:autoprompt', () => buildPluginAutoprompt())

  // misc
  handle('prompt:quick', () => quickPrompt().text)
  handle('app:info', () => ({ version: app.getVersion(), userData: userPath() }))
  handle('app:open-external', (url: string) => {
    if (isAllowedExternal(url)) return shell.openExternal(url)
  })
}

process.on('uncaughtException', error => logLine(`error: ${error.stack ?? error.message}`))
process.on('unhandledRejection', reason => logLine(`promesa rechazada: ${reason instanceof Error ? reason.stack : String(reason)}`))

if (!refuseDebugLaunch()) {
  if (!app.requestSingleInstanceLock()) {
    app.quit()
  } else {
    app.on('second-instance', () => {
      if (!mainWindow) return
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    })

    app.whenReady().then(async () => {
      app.setAppUserModelId(APP_ID)
      Menu.setApplicationMenu(null)
      hardenSession(session.defaultSession)
      serveInterface()
      ensureBundledSkills()
      await reloadPlugins()
      logLine(`AbyssCode ${app.getVersion()} · plugins: ${plugins().map(p => p.id).join(', ') || 'none'}`)
      for (const { file, error } of pluginLoadErrors()) logLine(`plugin con error ${path.basename(file)}: ${error}`)
      registerIpc()
      createWindow()
      if (mainWindow) attachBrowser(mainWindow)
      void refreshModels()
    })

    app.on('window-all-closed', () => app.quit())
    app.on('before-quit', () => {
      agent.stopAll()
      stopAllBackground()
      stopLocal()
      destroyBrowser()
      closeMcp()
    })
  }
}
