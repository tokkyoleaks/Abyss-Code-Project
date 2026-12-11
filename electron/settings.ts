import { safeStorage } from 'electron'
import fs from 'node:fs'
import type { AccessMode, Effort, Language, LocalTune, LogoId, Settings, SettingsView, SkillEntry } from '../shared/types'
import { isLocal, localModels } from './local'
import { defaultWorkspace, userPath, writeFileAtomic } from './paths'

const SETTINGS_FILE = () => userPath('settings.json')
const KEY_FILE = () => userPath('credentials.bin')

// A first launch always starts in English; people can switch to Spanish in Settings.
const DEFAULTS: Settings = {
  language: 'en',
  logo: 1,
  model: 'deepseek-flash',
  effort: 'high',
  access: 'ask',
  workspace: null,
  plugins: {},
  libraryPath: null,
  skills: [],
  localTune: null,
}

const LANGUAGES: Language[] = ['es', 'en']
const EFFORTS: Effort[] = ['off', 'low', 'high', 'max']
const ACCESS: AccessMode[] = ['ask', 'auto-edit', 'full']

let current: Settings | null = null
let cachedKey: string | null | undefined

/** Keep only known keys with valid values; anything else falls back to the default. */
function sanitize(raw: Partial<Settings>): Settings {
  const s = { ...DEFAULTS }
  if (LANGUAGES.includes(raw.language as Language)) s.language = raw.language as Language
  if ([1, 2, 3, 4].includes(raw.logo as number)) s.logo = raw.logo as LogoId
  if (typeof raw.model === 'string' && raw.model.trim()) s.model = raw.model.trim()
  if (s.model === 'local/AbyssCoder-30B-A3B-IQ3XXS') s.model = 'local/AbyssCode-30B-Albitrated'
  if (EFFORTS.includes(raw.effort as Effort)) s.effort = raw.effort as Effort
  if (ACCESS.includes(raw.access as AccessMode)) s.access = raw.access as AccessMode
  if (typeof raw.workspace === 'string' && raw.workspace.trim()) s.workspace = raw.workspace
  if (raw.plugins && typeof raw.plugins === 'object') {
    s.plugins = Object.fromEntries(
      Object.entries(raw.plugins).filter(([, v]) => typeof v === 'boolean'),
    ) as Record<string, boolean>
  }
  if (typeof raw.libraryPath === 'string' && raw.libraryPath.trim()) s.libraryPath = raw.libraryPath.trim()
  if (Array.isArray(raw.skills)) s.skills = raw.skills.filter(isSkill)
  if (isTune(raw.localTune)) s.localTune = raw.localTune
  return s
}

function isSkill(value: unknown): value is SkillEntry {
  if (!value || typeof value !== 'object') return false
  const skill = value as SkillEntry
  return typeof skill.id === 'string' && typeof skill.name === 'string' && typeof skill.file === 'string' && typeof skill.enabled === 'boolean'
}

function isTune(value: unknown): value is LocalTune {
  if (!value || typeof value !== 'object') return false
  const tune = value as LocalTune
  return (tune.cacheType === 'q4_0' || tune.cacheType === 'q8_0')
    && Number.isInteger(tune.ctx) && tune.ctx >= 4096 && tune.ctx <= 131_072
    && Number.isInteger(tune.batch) && tune.batch >= 256 && tune.batch <= 8192
    && typeof tune.summary === 'string'
}

export function getSettings(): Settings {
  if (!current) {
    try {
      current = sanitize(JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8')))
    } catch {
      current = { ...DEFAULTS }
    }
  }
  return current
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const next = sanitize({ ...getSettings(), ...patch })
  current = next
  writeFileAtomic(SETTINGS_FILE(), JSON.stringify(next, null, 2))
  return next
}

export function workspaceOf(settings: Settings): string {
  return settings.workspace ?? defaultWorkspace()
}

// ── API key: encrypted with the OS user account (DPAPI on Windows) ───────────

export function getApiKey(): string | null {
  if (cachedKey !== undefined) return cachedKey
  cachedKey = null
  try {
    const raw = fs.readFileSync(KEY_FILE())
    cachedKey = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : null
  } catch {
    cachedKey = null
  }
  return cachedKey
}

export function setApiKey(key: string | null): void {
  if (key === null) {
    try { fs.rmSync(KEY_FILE(), { force: true }) } catch { /* already gone */ }
    cachedKey = null
    return
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error(getSettings().language === 'es'
      ? 'El cifrado del sistema no está disponible en este equipo.'
      : 'System encryption is not available on this computer.')
  }
  writeFileAtomic(KEY_FILE(), safeStorage.encryptString(key))
  cachedKey = key
}

const LOCAL_MODEL = 'local/AbyssCode-30B-Albitrated'

export function settingsView(): SettingsView {
  const s = getSettings()
  const key = getApiKey()
  // Without a DeepSeek key the app runs the local model. The home screen does not ask for a key.
  if (!key && !isLocal(s.model)) {
    const locals = localModels()
    const preferred = locals.find(id => id === LOCAL_MODEL) ?? locals[0]
    if (preferred) updateSettings({ model: preferred })
  }
  const current = getSettings()
  return {
    ...current,
    connected: Boolean(key),
    keyHint: key ? key.slice(-4) : null,
    ready: Boolean(key) || isLocal(current.model),
    defaultWorkspace: defaultWorkspace(),
  }
}
