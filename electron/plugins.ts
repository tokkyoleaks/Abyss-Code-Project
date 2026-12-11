import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { LuaFactory } from 'wasmoon'
import type { Language, PluginInfo, PluginInstallResult } from '../shared/types'
import { tr } from './i18n'
import { ensureDir, RESOURCES, userPath } from './paths'
import { getSettings, updateSettings } from './settings'

/**
 * Text a plugin can give in one language (`"..."`) or in several
 * (`{ en = "...", es = "..." }`); the interface shows the one that matches.
 */
export type LocalText = string | Partial<Record<string, string>>

export interface SubagentSpec {
  name: LocalText
  instructions: LocalText
  tools: 'read' | 'all'
  trigger: 'changes' | 'always'
}

export interface Plugin {
  id: string
  name: LocalText
  version: string
  author: string
  description: LocalText
  type: 'behavior' | 'subagent'
  instructions: LocalText
  commands: { name: LocalText; description: LocalText; prompt: LocalText }[]
  subagent?: SubagentSpec
  builtin: boolean
  enabled: boolean
  file: string
}

/** The text for the current language, falling back to English, then Spanish, then whatever is there. */
export function pick(text: LocalText, language: Language = getSettings().language): string {
  if (typeof text === 'string') return text
  return text[language] ?? text.en ?? text.es ?? Object.values(text).find(v => typeof v === 'string') ?? ''
}

const BUILTIN_DIR = () => path.join(RESOURCES, 'plugins')
const USER_DIR = () => ensureDir(userPath('plugins'))
const MAX_SOURCE_BYTES = 256 * 1024

// Runs inside Lua: loads the plugin source in an empty sandbox (no os, io,
// require or debug), caps its run time with an instruction-count hook, and
// returns the resulting table as JSON so no Lua object ever crosses into JS.
// Errors come back as codes that JS turns into a message in the app language.
const LOADER = String.raw`
local hook = debug.sethook
local sandbox = {
  string = string, table = table, math = math, utf8 = utf8,
  pairs = pairs, ipairs = ipairs, next = next, select = select, type = type,
  tostring = tostring, tonumber = tonumber, error = error, assert = assert,
  pcall = pcall, setmetatable = setmetatable, getmetatable = getmetatable,
  rawget = rawget, rawset = rawset, rawequal = rawequal, rawlen = rawlen,
  print = function() end,
}
sandbox._G = sandbox

local function encode(v, depth)
  if depth > 24 then error("ABYSS_TOO_DEEP", 0) end
  local t = type(v)
  if t == "nil" then return "null"
  elseif t == "boolean" then return v and "true" or "false"
  elseif t == "number" then
    if v ~= v or v == math.huge or v == -math.huge then return "null" end
    return string.format("%.14g", v)
  elseif t == "string" then
    local escaped = v:gsub('[%c"\\]', function(c)
      local map = { ['"'] = '\\"', ['\\'] = '\\\\', ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t' }
      return map[c] or string.format("\\u%04x", c:byte())
    end)
    return '"' .. escaped .. '"'
  elseif t == "table" then
    local n = #v
    local isArray = n > 0
    if isArray then
      for k in pairs(v) do
        if type(k) ~= "number" or k < 1 or k > n or k % 1 ~= 0 then isArray = false break end
      end
    end
    local parts = {}
    if isArray then
      for i = 1, n do parts[#parts + 1] = encode(v[i], depth + 1) end
      return "[" .. table.concat(parts, ",") .. "]"
    end
    for k, val in pairs(v) do
      if type(val) ~= "function" then
        parts[#parts + 1] = encode(tostring(k), depth + 1) .. ":" .. encode(val, depth + 1)
      end
    end
    return "{" .. table.concat(parts, ",") .. "}"
  end
  return "null"
end

local fn, err = load(__abyss_source, "=plugin", "t", sandbox)
if not fn then return encode({ __error = "syntax", detail = tostring(err) }, 0) end
hook(function() error("ABYSS_TIMEOUT", 0) end, "", 5000000)
local ok, result = pcall(fn)
hook()
if not ok then return encode({ __error = "runtime", detail = tostring(result) }, 0) end
if type(result) ~= "table" then return encode({ __error = "not-table" }, 0) end
local okEncode, json = pcall(encode, result, 0)
if not okEncode then return encode({ __error = "runtime", detail = tostring(json) }, 0) end
return json
`

let factory: LuaFactory | null = null

function luaFactory(): LuaFactory {
  if (!factory) {
    const wasm = createRequire(import.meta.url).resolve('wasmoon/dist/glue.wasm')
    factory = new LuaFactory(wasm)
  }
  return factory
}

class PluginError extends Error {}

function loaderError(code: unknown, detail: unknown): string {
  const info = typeof detail === 'string' ? detail : ''
  if (info.includes('ABYSS_TIMEOUT')) return tr('El plugin tarda demasiado en cargarse.', 'The plugin takes too long to load.')
  if (info.includes('ABYSS_TOO_DEEP')) return tr('El plugin tiene tablas demasiado anidadas.', 'The plugin has tables nested too deeply.')
  if (code === 'syntax') return tr(`Error de sintaxis: ${info}`, `Syntax error: ${info}`)
  if (code === 'not-table') return tr("El plugin debe terminar con 'return { ... }'.", "The plugin must end with 'return { ... }'.")
  return tr(`Error al ejecutar el plugin: ${info}`, `Error while running the plugin: ${info}`)
}

function missing(field: string): PluginError {
  return new PluginError(tr(`Falta el campo "${field}".`, `The "${field}" field is missing.`))
}

function tooLong(field: string, max: number): PluginError {
  return new PluginError(tr(`El campo "${field}" es demasiado largo (máximo ${max} caracteres).`, `The "${field}" field is too long (maximum ${max} characters).`))
}

function text(value: unknown, field: string, max: number, required: boolean): string {
  if (value === undefined || value === null || value === '') {
    if (required) throw missing(field)
    return ''
  }
  if (typeof value !== 'string') throw new PluginError(tr(`El campo "${field}" debe ser texto.`, `The "${field}" field must be text.`))
  if (value.length > max) throw tooLong(field, max)
  return value.trim()
}

/** A text field that may also be a table of languages: { en = "...", es = "..." }. */
function localText(value: unknown, field: string, max: number, required: boolean): LocalText {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const entries = Object.entries(value as Record<string, unknown>)
    const out: Record<string, string> = {}
    for (const [language, item] of entries) {
      if (typeof item !== 'string') {
        throw new PluginError(tr(`"${field}.${language}" debe ser texto.`, `"${field}.${language}" must be text.`))
      }
      if (item.length > max) throw tooLong(`${field}.${language}`, max)
      if (item.trim()) out[language] = item.trim()
    }
    if (Object.keys(out).length === 0) {
      if (required) throw missing(field)
      return ''
    }
    return out
  }
  return text(value, field, max, required)
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

function validate(raw: Record<string, unknown>, file: string, builtin: boolean): Plugin {
  const name = localText(raw.name, 'name', 60, true)
  const id = text(raw.id, 'id', 40, false) || slug(pick(name, 'en'))
  if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(id)) {
    throw new PluginError(tr(
      'El "id" solo puede tener minúsculas, números, guiones y guiones bajos (2 a 40 caracteres).',
      'The "id" may only contain lowercase letters, numbers, hyphens and underscores (2 to 40 characters).',
    ))
  }
  const type = raw.type === undefined ? 'behavior' : raw.type
  if (type !== 'behavior' && type !== 'subagent') {
    throw new PluginError(tr('El campo "type" debe ser "behavior" o "subagent".', 'The "type" field must be "behavior" or "subagent".'))
  }

  const commands: Plugin['commands'] = []
  if (raw.commands !== undefined) {
    if (!Array.isArray(raw.commands)) {
      throw new PluginError(tr('"commands" debe ser una lista: commands = { { ... }, { ... } }.', '"commands" must be a list: commands = { { ... }, { ... } }.'))
    }
    if (raw.commands.length > 20) throw new PluginError(tr('Un plugin puede tener como mucho 20 comandos.', 'A plugin can have at most 20 commands.'))
    for (const entry of raw.commands) {
      if (!entry || typeof entry !== 'object') {
        throw new PluginError(tr('Cada comando debe ser una tabla { name = ..., prompt = ... }.', 'Each command must be a table { name = ..., prompt = ... }.'))
      }
      const command = entry as Record<string, unknown>
      // The command name may also differ per language: name = { en = "explain", es = "explica" }.
      const rawName = localText(command.name, 'commands.name', 31, true)
      const commandName = typeof rawName === 'string'
        ? rawName.replace(/^\//, '')
        : Object.fromEntries(Object.entries(rawName).map(([language, value]) => [language, (value ?? '').replace(/^\//, '')]))
      for (const value of typeof commandName === 'string' ? [commandName] : Object.values(commandName)) {
        if (!/^[a-z0-9][a-z0-9_-]{0,29}$/.test(value ?? '')) {
          throw new PluginError(tr(
            `El comando "${value}" solo puede tener minúsculas, números y guiones.`,
            `The command "${value}" may only contain lowercase letters, numbers and hyphens.`,
          ))
        }
      }
      commands.push({
        name: commandName,
        description: localText(command.description, 'commands.description', 160, false),
        prompt: localText(command.prompt, 'commands.prompt', 8_000, true),
      })
    }
  }

  let subagent: SubagentSpec | undefined
  if (type === 'subagent') {
    const spec = raw.subagent
    if (!spec || typeof spec !== 'object') {
      throw new PluginError(tr(
        'Un plugin de tipo "subagent" necesita la tabla subagent = { instructions = ... }.',
        'A "subagent" plugin needs the table subagent = { instructions = ... }.',
      ))
    }
    const s = spec as Record<string, unknown>
    const tools = s.tools === undefined ? 'read' : s.tools
    if (tools !== 'read' && tools !== 'all') throw new PluginError(tr('subagent.tools debe ser "read" o "all".', 'subagent.tools must be "read" or "all".'))
    const trigger = s.trigger === undefined ? 'changes' : s.trigger
    if (trigger !== 'changes' && trigger !== 'always') {
      throw new PluginError(tr('subagent.trigger debe ser "changes" o "always".', 'subagent.trigger must be "changes" or "always".'))
    }
    const subName = localText(s.name, 'subagent.name', 40, false)
    subagent = {
      name: subName || name,
      instructions: localText(s.instructions, 'subagent.instructions', 20_000, true),
      tools,
      trigger,
    }
  }

  const instructions = localText(raw.instructions, 'instructions', 20_000, false)
  if (type === 'behavior' && !instructions && commands.length === 0) {
    throw new PluginError(tr(
      'El plugin necesita "instructions" o al menos un comando en "commands".',
      'The plugin needs "instructions" or at least one command in "commands".',
    ))
  }

  return {
    id,
    name,
    version: text(raw.version, 'version', 20, false) || '1.0.0',
    author: text(raw.author, 'author', 60, false),
    description: localText(raw.description, 'description', 300, false),
    type,
    commands,
    instructions,
    subagent,
    builtin,
    enabled: false,
    file,
  }
}

/** Evaluate Lua plugin source in the sandbox and validate the table it returns. */
export async function parsePlugin(source: string, file = '', builtin = false): Promise<Plugin> {
  if (Buffer.byteLength(source, 'utf8') > MAX_SOURCE_BYTES) {
    throw new PluginError(tr('El archivo del plugin es demasiado grande (máximo 256 KB).', 'The plugin file is too large (maximum 256 KB).'))
  }
  const engine = await luaFactory().createEngine({ injectObjects: false, enableProxy: false })
  try {
    engine.global.set('__abyss_source', source.replace(/^﻿/, ''))
    const json = await engine.doString(LOADER)
    if (typeof json !== 'string') throw new PluginError(tr('No se pudo leer el plugin.', 'The plugin could not be read.'))
    const raw = JSON.parse(json) as Record<string, unknown>
    if (raw.__error !== undefined) throw new PluginError(loaderError(raw.__error, raw.detail))
    return validate(raw, file, builtin)
  } finally {
    engine.global.close()
  }
}

// ── registry ────────────────────────────────────────────────────────────────

let registry: Plugin[] = []
const loadErrors: { file: string; error: string }[] = []

function enabledState(plugin: Plugin): boolean {
  const saved = getSettings().plugins[plugin.id]
  return saved ?? true
}

async function loadDir(dir: string, builtin: boolean): Promise<Plugin[]> {
  let files: string[] = []
  try {
    files = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith('.lua'))
  } catch {
    return []
  }
  const out: Plugin[] = []
  for (const name of files.sort()) {
    const file = path.join(dir, name)
    try {
      out.push(await parsePlugin(fs.readFileSync(file, 'utf8'), file, builtin))
    } catch (error) {
      loadErrors.push({ file, error: (error as Error).message })
    }
  }
  return out
}

export async function reloadPlugins(): Promise<void> {
  loadErrors.length = 0
  const builtins = await loadDir(BUILTIN_DIR(), true)
  const users = (await loadDir(USER_DIR(), false)).filter(p => !builtins.some(b => b.id === p.id))
  registry = [...builtins, ...users].map(p => ({ ...p, enabled: enabledState(p) }))
}

export function plugins(): Plugin[] {
  return registry.map(p => ({ ...p, enabled: enabledState(p) }))
}

export function activePlugins(): Plugin[] {
  return plugins().filter(p => p.enabled)
}

/** What the interface shows, with every text in the current language. */
export function pluginInfo(plugin: Plugin): PluginInfo {
  return {
    id: plugin.id,
    name: pick(plugin.name),
    version: plugin.version,
    author: plugin.author || tr('Desconocido', 'Unknown'),
    description: pick(plugin.description),
    type: plugin.type,
    commands: plugin.commands.map(c => ({ name: pick(c.name), description: pick(c.description), prompt: pick(c.prompt) })),
    builtin: plugin.builtin,
    enabled: plugin.enabled,
  }
}

export function setPluginEnabled(id: string, enabled: boolean): void {
  updateSettings({ plugins: { ...getSettings().plugins, [id]: enabled } })
}

/** Validate and save a plugin from source code (chat install button or imported file). */
export async function installPlugin(source: string): Promise<PluginInstallResult> {
  try {
    const plugin = await parsePlugin(source)
    if (registry.some(p => p.builtin && p.id === plugin.id)) {
      return {
        ok: false,
        error: tr(
          `El id "${plugin.id}" pertenece a un plugin incluido en AbyssCode. Cambia el id.`,
          `The id "${plugin.id}" belongs to a plugin built into AbyssCode. Change the id.`,
        ),
      }
    }
    const file = path.join(USER_DIR(), `${plugin.id}.lua`)
    fs.writeFileSync(file, source.replace(/^﻿/, ''), 'utf8')
    setPluginEnabled(plugin.id, true)
    await reloadPlugins()
    const saved = plugins().find(p => p.id === plugin.id)
    return { ok: true, plugin: saved ? pluginInfo(saved) : undefined }
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }
}

export async function removePlugin(id: string): Promise<boolean> {
  const plugin = registry.find(p => p.id === id)
  if (!plugin || plugin.builtin) return false
  fs.rmSync(plugin.file, { force: true })
  const { [id]: _removed, ...rest } = getSettings().plugins
  updateSettings({ plugins: rest })
  await reloadPlugins()
  return true
}

export function userPluginDir(): string {
  return USER_DIR()
}

export function pluginLoadErrors(): { file: string; error: string }[] {
  return [...loadErrors]
}
