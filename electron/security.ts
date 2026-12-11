import { app, shell, type BrowserWindow, type Session } from 'electron'
import { isDev } from './paths'

// Switches that would let someone attach a debugger or devtools to the app.
const DEBUG_SWITCHES = ['inspect', 'inspect-brk', 'inspect-port', 'remote-debugging-port', 'remote-debugging-pipe', 'remote-allow-origins', 'js-flags']

/**
 * Quit at startup if the packaged app was launched with debugging switches.
 * The Electron fuses set at build time already disable Node inspection and
 * ELECTRON_RUN_AS_NODE; this also covers Chromium's remote debugging.
 */
export function refuseDebugLaunch(): boolean {
  if (isDev) return false
  const flagged = process.argv.slice(1).some(arg => DEBUG_SWITCHES.some(sw => arg === `--${sw}` || arg.startsWith(`--${sw}=`)))
  if (flagged || DEBUG_SWITCHES.some(sw => app.commandLine.hasSwitch(sw))) {
    app.exit(0)
    return true
  }
  return false
}

export function isAllowedExternal(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:'
  } catch {
    return false
  }
}

/** Lock down a window: no devtools, no reload, no navigation, no popups (production). */
export function hardenWindow(win: BrowserWindow): void {
  const contents = win.webContents

  contents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternal(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event, url) => {
    if (isDev && url.startsWith(process.env.VITE_DEV_SERVER_URL ?? '\0')) return
    event.preventDefault()
  })
  contents.on('will-attach-webview', event => event.preventDefault())

  if (isDev) return

  contents.on('devtools-opened', () => contents.closeDevTools())
  void contents.setVisualZoomLevelLimits(1, 1)
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    const key = input.key.toLowerCase()
    const ctrl = input.control || input.meta
    const blocked =
      key === 'f12' ||
      key === 'f5' ||
      (ctrl && input.shift && ['i', 'j', 'c', 'r'].includes(key)) ||
      (ctrl && ['r', 'u', 'p', '+', '-', '=', '0'].includes(key))
    if (blocked) event.preventDefault()
  })
}

export function hardenSession(session: Session): void {
  session.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(permission === 'clipboard-sanitized-write')
  })
  session.setPermissionCheckHandler((_contents, permission) => permission === 'clipboard-sanitized-write')
}
