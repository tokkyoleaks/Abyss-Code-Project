import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import fg from 'fast-glob'
import type { ToolSchema } from './deepseek'
import { tr } from './i18n'
import { expandHome } from './paths'
import { openInBrowser, browserRead, browserEval, browserClick, browserConsole } from './browser'
import { findUi, readUi } from './library'
import { readWebKit } from './webkit'
import { findWebRefs } from './webrepos'
import { listTemplates, useTemplate } from './webtemplates'
import { buildPage, pageJunk, pageProblems } from './webbuild'
import { readSkill, saveSkill, listSkills, deleteSkill } from './skills'
import { remember, forget, listKnowledgeTool, usageStats, exportTraining } from './store'
import { mcpAdd, mcpList, mcpRemove, mcpTest, mcpTools, mcpCall } from './mcp'
import { osintLookup, osintCatalog } from './osint'
import { findFile } from './locate'
import { webFetch, webSearch } from './web'

export type ToolKind = 'read' | 'write' | 'exec' | 'control'

export interface ToolContext {
  workspace: string
  signal: AbortSignal
  onOutput(chunk: string): void
}

export interface ToolResult {
  text: string
  isError?: boolean
}

export interface Tool {
  schema: ToolSchema
  kind: ToolKind
  /** Paths the call touches, used to decide whether it stays inside the workspace. */
  paths(input: Record<string, unknown>, workspace: string): string[]
  run(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult>
}

const MAX_RESULT_CHARS = 30_000
const MAX_READ_LINES = 2_000
const MAX_LINE_CHARS = 2_000
const IGNORE = ['**/node_modules/**', '**/.git/**', '**/.venv/**', '**/__pycache__/**', '**/.next/**']
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|ico)$/i

// ── helpers ─────────────────────────────────────────────────────────────────

class ToolError extends Error {}

function str(input: Record<string, unknown>, key: string, required = true): string {
  const value = input[key]
  if (typeof value === 'string' && (value.length > 0 || !required)) return value
  if (!required && (value === undefined || value === null)) return ''
  throw new ToolError(tr(`Falta el parámetro "${key}" (texto).`, `Missing the "${key}" parameter (text).`))
}

function num(input: Record<string, unknown>, key: string): number | undefined {
  const value = input[key]
  if (value === undefined || value === null) return undefined
  const n = typeof value === 'string' ? Number(value) : value
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new ToolError(tr(`El parámetro "${key}" debe ser un número.`, `The "${key}" parameter must be a number.`))
  return n
}

export function resolvePath(p: string, workspace: string): string {
  return path.resolve(workspace, expandHome(p.trim()))
}

export function isInside(target: string, root: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(target))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

function truncate(text: string, limit = MAX_RESULT_CHARS): string {
  if (text.length <= limit) return text
  const head = Math.floor(limit * 0.3)
  const tail = limit - head
  const omitted = text.length - limit
  return `${text.slice(0, head)}\n\n… [${tr(`${omitted} caracteres omitidos`, `${omitted} characters omitted`)}] …\n\n${text.slice(-tail)}`
}

function isBinary(buf: Buffer): boolean {
  const sample = buf.subarray(0, 8_000)
  return sample.includes(0)
}

const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*(\x07|\x1b\\)/g
function stripAnsi(text: string): string {
  return text.replace(ANSI, '')
}

function toPosix(p: string): string {
  return p.split(path.sep).join('/')
}

// ── shell ───────────────────────────────────────────────────────────────────

let shellCache: { file: string; name: string } | null = null

/** PowerShell 7 when installed, otherwise Windows PowerShell; bash elsewhere. */
export function shell(): { file: string; name: string } {
  if (shellCache) return shellCache
  if (process.platform !== 'win32') {
    shellCache = { file: '/bin/bash', name: 'bash' }
  } else {
    const probe = spawnSync('where.exe', ['pwsh.exe'], { windowsHide: true, encoding: 'utf8' })
    const pwsh = probe.status === 0 ? probe.stdout.split(/\r?\n/)[0]?.trim() : ''
    shellCache = pwsh ? { file: pwsh, name: 'PowerShell 7 (pwsh)' } : { file: 'powershell.exe', name: 'Windows PowerShell 5.1' }
  }
  return shellCache
}

function psQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

/**
 * Open a real console window on the desktop and run the command there.
 * The window stays open (-NoExit) so the user can see it and keep using it.
 */
function openVisibleWindow(command: string, cwd: string): Promise<void> {
  const file = path.join(os.tmpdir(), `abyss-win-${process.pid}-${Date.now()}.ps1`)
  const script = [
    "try { $Host.UI.RawUI.WindowTitle = 'AbyssCode' } catch {}",
    `$ErrorActionPreference = 'Continue'`,
    `Set-Location -LiteralPath ${psQuote(cwd)}`,
    command,
  ].join('\r\n')
  fs.writeFileSync(file, `\uFEFF${script}`, 'utf8')
  const launch = [
    'Start-Process',
    '-FilePath', psQuote(shell().file),
    '-WorkingDirectory', psQuote(cwd),
    '-WindowStyle', 'Normal',
    '-ArgumentList', `'-NoExit','-NoLogo','-NoProfile','-ExecutionPolicy','Bypass','-File',${psQuote(file)}`,
  ].join(' ')
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', launch], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let err = ''
    child.stderr?.on('data', (data: Buffer) => { err += data.toString('utf8') })
    child.on('error', reject)
    child.on('close', code => {
      if (code === 0) resolve()
      else reject(new Error(err.trim() || `Start-Process terminó con código ${code}`))
    })
  })
}

function spawnShell(command: string, cwd: string): ChildProcess {
  const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', TERM: 'dumb', CI: process.env.CI ?? '' }
  if (process.platform !== 'win32') {
    return spawn(shell().file, ['-lc', command], { cwd, env, detached: true })
  }
  const script = [
    "$ProgressPreference = 'SilentlyContinue'",
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '$OutputEncoding = [System.Text.Encoding]::UTF8',
    command,
    '$__abyssOk = $?',
    'if ($LASTEXITCODE -is [int] -and $LASTEXITCODE -ne 0) { exit $LASTEXITCODE }',
    'if (-not $__abyssOk) { exit 1 }',
  ].join('\n')
  const encoded = Buffer.from(script, 'utf16le').toString('base64')
  const args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass']
  if (encoded.length < 24_000) {
    args.push('-EncodedCommand', encoded)
  } else {
    // Very long scripts go through a temporary file to stay under the command-line limit.
    const file = path.join(os.tmpdir(), `abyss-${process.pid}-${Date.now()}.ps1`)
    fs.writeFileSync(file, `﻿${script}`, 'utf8')
    args.push('-File', file)
  }
  return spawn(shell().file, args, { cwd, env, windowsHide: true })
}

function killTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
  } else {
    try { process.kill(-child.pid, 'SIGKILL') } catch { child.kill('SIGKILL') }
  }
}

interface Background {
  child: ChildProcess
  command: string
  output: string
  read: number
  exitCode: number | null
}

const background = new Map<string, Background>()
let backgroundSeq = 0

function jobState(job: Background): string {
  return job.exitCode === null
    ? tr('sigue en marcha', 'still running')
    : tr(`terminó con código ${job.exitCode}`, `finished with code ${job.exitCode}`)
}

function noSuchJob(): string {
  return tr('No existe ese proceso en segundo plano.', 'There is no such background process.')
}

function moreText(count: number): string {
  return tr(`… y ${count} más`, `… and ${count} more`)
}

export function stopAllBackground(): void {
  for (const job of background.values()) killTree(job.child)
  background.clear()
}

// ── tools ───────────────────────────────────────────────────────────────────

const readFile: Tool = {
  kind: 'read',
  schema: {
    name: 'read_file',
    description: 'Read a text file. Returns numbered lines (like `cat -n`). Use offset/limit for large files. Always read a file before editing it.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path, absolute or relative to the workspace.' },
        offset: { type: 'number', description: 'First line to read (1-based). Optional.' },
        limit: { type: 'number', description: `Number of lines to read (max ${MAX_READ_LINES}). Optional.` },
      },
      required: ['path'],
    },
  },
  paths: (input, ws) => [resolvePath(str(input, 'path'), ws)],
  async run(input, ctx) {
    const file = resolvePath(str(input, 'path'), ctx.workspace)
    const stat = await fs.promises.stat(file).catch(() => null)
    if (!stat) throw new ToolError(tr(`No existe el archivo: ${file}`, `File not found: ${file}`))
    if (stat.isDirectory()) throw new ToolError(tr(`${file} es una carpeta. Usa list_dir.`, `${file} is a folder. Use list_dir.`))
    if (IMAGE_EXT.test(file)) {
      return {
        text: tr(
          `${file} es una imagen (${stat.size} bytes). Pide al usuario que la adjunte en el chat si necesitas verla.`,
          `${file} is an image (${stat.size} bytes). Ask the user to attach it in the chat if you need to see it.`,
        ),
      }
    }
    if (stat.size > 20 * 1024 * 1024) {
      const mb = (stat.size / 1048576).toFixed(1)
      throw new ToolError(tr(
        `El archivo pesa ${mb} MB; es demasiado grande para leerlo entero. Usa grep o run_command.`,
        `The file is ${mb} MB, too large to read in full. Use grep or run_command.`,
      ))
    }
    const buf = await fs.promises.readFile(file)
    if (isBinary(buf)) {
      return { text: tr(`${file} es un archivo binario (${stat.size} bytes); no se puede mostrar como texto.`, `${file} is a binary file (${stat.size} bytes); it cannot be shown as text.`) }
    }
    const lines = buf.toString('utf8').split(/\r?\n/)
    const start = Math.max(1, Math.floor(num(input, 'offset') ?? 1))
    const count = Math.min(MAX_READ_LINES, Math.max(1, Math.floor(num(input, 'limit') ?? MAX_READ_LINES)))
    const slice = lines.slice(start - 1, start - 1 + count)
    const width = String(start + slice.length).length
    const body = slice
      .map((line, i) => `${String(start + i).padStart(width)}\t${line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)}…` : line}`)
      .join('\n')
    const next = start + slice.length
    const more = next - 1 < lines.length
      ? `\n\n[${tr(`Archivo de ${lines.length} líneas. Quedan más: usa offset=${next}.`, `File has ${lines.length} lines. There is more: use offset=${next}.`)}]`
      : ''
    return { text: truncate((body || tr('(archivo vacío)', '(empty file)')) + more) }
  },
}

const writeFile: Tool = {
  kind: 'write',
  schema: {
    name: 'write_file',
    description: 'Create a file or overwrite it completely. Parent folders are created. Prefer edit_file for changes to existing files.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path, absolute or relative to the workspace.' },
        content: { type: 'string', description: 'Full file content.' },
      },
      required: ['path', 'content'],
    },
  },
  paths: (input, ws) => [resolvePath(str(input, 'path'), ws)],
  async run(input, ctx) {
    const file = resolvePath(str(input, 'path'), ctx.workspace)
    const content = str(input, 'content', false)
    // An HTML page full of "Tool 1" and placeholder links is not a page. Refuse it
    // and say why, so the model fixes it instead of shipping the template.
    if (/\.html?$/i.test(file)) {
      const junk = pageJunk(content)
      if (junk.length > 0) {
        throw new ToolError(tr(
          `No he escrito la página: ${junk.join(', ')}. Eso no es una página terminada. Usa build_page para la base y cambia los textos, sin dejar huecos ni enlaces inventados.`,
          `I did not write the page: it ${junk.join(', ')}. That is not a finished page. Use build_page for the base and change the words, without placeholders or invented links.`,
        ))
      }
    }
    const existed = fs.existsSync(file)
    await fs.promises.mkdir(path.dirname(file), { recursive: true })
    await fs.promises.writeFile(file, content, 'utf8')
    const lines = content === '' ? 0 : content.split(/\r?\n/).length
    const thin = /\.html?$/i.test(file) ? pageProblems(content) : []
    const note = thin.length > 0
      ? tr(`\nAviso: la página aún ${thin.join(', ')}. Complétala antes de darla por terminada.`, `\nNote: the page still ${thin.join(', ')}. Finish it before calling it done.`)
      : ''
    return {
      text: (existed
        ? tr(`Sobrescrito: ${file} (${lines} líneas).`, `Overwritten: ${file} (${lines} lines).`)
        : tr(`Creado: ${file} (${lines} líneas).`, `Created: ${file} (${lines} lines).`)) + note,
    }
  },
}

const editFile: Tool = {
  kind: 'write',
  schema: {
    name: 'edit_file',
    description: 'Replace an exact string in a file. old_string must match the file exactly (including indentation) and be unique unless replace_all is true. Read the file first.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path, absolute or relative to the workspace.' },
        old_string: { type: 'string', description: 'Exact text to replace.' },
        new_string: { type: 'string', description: 'Replacement text.' },
        replace_all: { type: 'boolean', description: 'Replace every occurrence. Optional.' },
      },
      required: ['path', 'old_string', 'new_string'],
    },
  },
  paths: (input, ws) => [resolvePath(str(input, 'path'), ws)],
  async run(input, ctx) {
    const file = resolvePath(str(input, 'path'), ctx.workspace)
    const oldString = str(input, 'old_string')
    const newString = str(input, 'new_string', false)
    if (oldString === newString) {
      throw new ToolError(tr('old_string y new_string son iguales; no hay nada que cambiar.', 'old_string and new_string are the same; there is nothing to change.'))
    }
    const original = await fs.promises.readFile(file, 'utf8').catch(() => null)
    if (original === null) throw new ToolError(tr(`No existe el archivo: ${file}`, `File not found: ${file}`))
    // Files saved with CRLF still match edits the model writes with LF.
    const crlf = original.includes('\r\n')
    const text = crlf ? original.replace(/\r\n/g, '\n') : original
    const needle = oldString.replace(/\r\n/g, '\n')
    const replacement = newString.replace(/\r\n/g, '\n')
    const count = text.split(needle).length - 1
    if (count === 0) {
      throw new ToolError(tr(
        'No se encontró old_string en el archivo. Vuelve a leerlo y copia el texto exacto.',
        'old_string was not found in the file. Read it again and copy the exact text.',
      ))
    }
    if (count > 1 && input.replace_all !== true) {
      throw new ToolError(tr(
        `old_string aparece ${count} veces. Añade más contexto para que sea único o usa replace_all.`,
        `old_string appears ${count} times. Add more context to make it unique or use replace_all.`,
      ))
    }
    const updated = input.replace_all === true ? text.split(needle).join(replacement) : text.replace(needle, () => replacement)
    if (/\.html?$/i.test(file)) {
      const before = new Set(pageJunk(text))
      const introduced = pageJunk(updated).filter(problem => !before.has(problem))
      if (introduced.length > 0) {
        throw new ToolError(tr(
          `La edición dejaría la página con ${introduced.join(', ')}. No metas texto de relleno ni enlaces inventados.`,
          `The edit would leave the page with ${introduced.join(', ')}. Do not add filler text or invented links.`,
        ))
      }
    }
    await fs.promises.writeFile(file, crlf ? updated.replace(/\n/g, '\r\n') : updated, 'utf8')
    const changes = input.replace_all === true ? count : 1
    return {
      text: tr(
        `Editado: ${file} (${changes} ${changes === 1 ? 'cambio' : 'cambios'}).`,
        `Edited: ${file} (${changes} ${changes === 1 ? 'change' : 'changes'}).`,
      ),
    }
  },
}

const listDir: Tool = {
  kind: 'read',
  schema: {
    name: 'list_dir',
    description: 'List the entries of a folder (files and subfolders with sizes).',
    input_schema: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Folder path. Defaults to the workspace.' } },
    },
  },
  paths: (input, ws) => [resolvePath(str(input, 'path', false) || '.', ws)],
  async run(input, ctx) {
    const dir = resolvePath(str(input, 'path', false) || '.', ctx.workspace)
    const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => null)
    if (!entries) throw new ToolError(tr(`No se puede abrir la carpeta: ${dir}`, `Cannot open the folder: ${dir}`))
    entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
    const lines: string[] = []
    for (const entry of entries.slice(0, 500)) {
      if (entry.isDirectory()) {
        lines.push(`${entry.name}/`)
      } else {
        const size = await fs.promises.stat(path.join(dir, entry.name)).then(s => s.size).catch(() => 0)
        lines.push(`${entry.name}  (${size < 1024 ? `${size} B` : `${(size / 1024).toFixed(1)} KB`})`)
      }
    }
    if (entries.length > 500) lines.push(moreText(entries.length - 500))
    return { text: `${dir}\n${lines.join('\n') || tr('(carpeta vacía)', '(empty folder)')}` }
  },
}

const globTool: Tool = {
  kind: 'read',
  schema: {
    name: 'glob',
    description: 'Find files by glob pattern, e.g. "**/*.lua" or "src/**/*.ts". node_modules and .git are skipped. Newest first.',
    input_schema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Glob pattern.' },
        path: { type: 'string', description: 'Folder to search in. Defaults to the workspace.' },
      },
      required: ['pattern'],
    },
  },
  paths: (input, ws) => [resolvePath(str(input, 'path', false) || '.', ws)],
  async run(input, ctx) {
    const cwd = resolvePath(str(input, 'path', false) || '.', ctx.workspace)
    const files = await fg(str(input, 'pattern'), { cwd, ignore: IGNORE, dot: true, onlyFiles: true, stats: true, suppressErrors: true })
    files.sort((a, b) => (b.stats?.mtimeMs ?? 0) - (a.stats?.mtimeMs ?? 0))
    const shown = files.slice(0, 200).map(f => f.path)
    const more = files.length > 200 ? `\n${moreText(files.length - 200)}` : ''
    return { text: shown.length ? `${shown.join('\n')}${more}` : tr('Sin resultados.', 'No results.') }
  },
}

const grepTool: Tool = {
  kind: 'read',
  schema: {
    name: 'grep',
    description: 'Search file contents with a regular expression (JavaScript syntax). Returns "file:line: text" matches.',
    input_schema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Regular expression.' },
        path: { type: 'string', description: 'File or folder to search. Defaults to the workspace.' },
        glob: { type: 'string', description: 'Only search files matching this glob, e.g. "**/*.py". Optional.' },
        ignore_case: { type: 'boolean', description: 'Case-insensitive search. Optional.' },
      },
      required: ['pattern'],
    },
  },
  paths: (input, ws) => [resolvePath(str(input, 'path', false) || '.', ws)],
  async run(input, ctx) {
    let regex: RegExp
    try {
      regex = new RegExp(str(input, 'pattern'), input.ignore_case === true ? 'i' : '')
    } catch (error) {
      throw new ToolError(tr(`Expresión regular no válida: ${(error as Error).message}`, `Invalid regular expression: ${(error as Error).message}`))
    }
    const target = resolvePath(str(input, 'path', false) || '.', ctx.workspace)
    const stat = await fs.promises.stat(target).catch(() => null)
    if (!stat) throw new ToolError(tr(`No existe: ${target}`, `Not found: ${target}`))
    const base = stat.isDirectory() ? target : path.dirname(target)
    const files = stat.isDirectory()
      ? await fg(str(input, 'glob', false) || '**/*', { cwd: target, ignore: IGNORE, dot: true, onlyFiles: true, suppressErrors: true })
      : [path.basename(target)]
    const matches: string[] = []
    let scanned = 0
    for (const rel of files) {
      if (ctx.signal.aborted || matches.length >= 200 || scanned >= 20_000) break
      const file = path.join(base, rel)
      const size = await fs.promises.stat(file).then(s => s.size).catch(() => 0)
      if (size === 0 || size > 2 * 1024 * 1024 || IMAGE_EXT.test(file)) continue
      const buf = await fs.promises.readFile(file).catch(() => null)
      if (!buf || isBinary(buf)) continue
      scanned++
      const lines = buf.toString('utf8').split(/\r?\n/)
      for (let i = 0; i < lines.length && matches.length < 200; i++) {
        if (regex.test(lines[i]!)) matches.push(`${toPosix(rel)}:${i + 1}: ${lines[i]!.trim().slice(0, 300)}`)
      }
    }
    if (matches.length === 0) return { text: tr('Sin coincidencias.', 'No matches.') }
    const limit = matches.length >= 200 ? `\n… ${tr('(límite de 200 resultados)', '(200 result limit)')}` : ''
    return { text: truncate(matches.join('\n') + limit) }
  },
}

const runCommand: Tool = {
  kind: 'exec',
  schema: {
    name: 'run_command',
    description:
      'Run a shell command on the user\'s computer. On Windows the shell is PowerShell. ' +
      'By default it runs hidden and returns the output here: use that to compile, test, install and check results. ' +
      'Set visible=true to open a real console window on the user\'s desktop that stays open. Use visible=true whenever the user wants to see, open or launch something on their PC (an app, a game, a script, "run it on my PC", "open it"). ' +
      'For servers or long-running processes whose output you need to read, set background=true, then use command_output and stop_command.',
    input_schema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'The command or script to run.' },
        cwd: { type: 'string', description: 'Working folder. Defaults to the workspace.' },
        timeout_seconds: { type: 'number', description: 'Maximum run time (default 120, max 900). Ignored in background mode.' },
        background: { type: 'boolean', description: 'Start the process hidden and return immediately. Optional.' },
        visible: { type: 'boolean', description: 'Open a real window on the user\'s desktop and leave it open. Use when they want to see or launch something on their PC.' },
      },
      required: ['command'],
    },
  },
  paths: (input, ws) => [resolvePath(str(input, 'cwd', false) || '.', ws)],
  async run(input, ctx) {
    const command = str(input, 'command')
    const cwd = resolvePath(str(input, 'cwd', false) || '.', ctx.workspace)
    if (!fs.existsSync(cwd)) throw new ToolError(tr(`La carpeta de trabajo no existe: ${cwd}`, `The working folder does not exist: ${cwd}`))

    if (input.visible === true) {
      if (process.platform !== 'win32') throw new ToolError(tr('Abrir una ventana en el escritorio solo está disponible en Windows.', 'Opening a desktop window is only available on Windows.'))
      try {
        await openVisibleWindow(command, cwd)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new ToolError(tr(`No se pudo abrir la ventana: ${message}`, `Could not open the window: ${message}`))
      }
      const text = tr(
        'Abierto en una ventana de PowerShell en el escritorio del usuario. La ventana se queda abierta.',
        'Opened in a PowerShell window on the user\'s desktop. The window stays open.',
      )
      ctx.onOutput(text)
      return { text }
    }

    if (input.background === true) {
      const id = `bg${++backgroundSeq}`
      const child = spawnShell(command, cwd)
      const job: Background = { child, command, output: '', read: 0, exitCode: null }
      background.set(id, job)
      const collect = (data: Buffer) => {
        job.output = (job.output + stripAnsi(data.toString('utf8'))).slice(-200_000)
      }
      child.stdout?.on('data', collect)
      child.stderr?.on('data', collect)
      child.on('close', code => { job.exitCode = code ?? -1 })
      child.on('error', error => { job.output += `\n${error.message}`; job.exitCode = -1 })
      await new Promise(resolve => setTimeout(resolve, 4_000))
      job.read = job.output.length
      ctx.onOutput(job.output)
      return {
        text: truncate(tr(
          `Proceso en segundo plano ${id} (${jobState(job)}).\nSalida inicial:\n${job.output || '(sin salida todavía)'}`,
          `Background process ${id} (${jobState(job)}).\nFirst output:\n${job.output || '(no output yet)'}`,
        )),
      }
    }

    const timeout = Math.min(900, Math.max(1, num(input, 'timeout_seconds') ?? 120)) * 1000
    return await new Promise<ToolResult>(resolve => {
      const child = spawnShell(command, cwd)
      let output = ''
      let timedOut = false
      const collect = (data: Buffer) => {
        const text = stripAnsi(data.toString('utf8'))
        output = (output + text).slice(-400_000)
        ctx.onOutput(text)
      }
      child.stdout?.on('data', collect)
      child.stderr?.on('data', collect)
      const timer = setTimeout(() => { timedOut = true; killTree(child) }, timeout)
      const onAbort = () => killTree(child)
      ctx.signal.addEventListener('abort', onAbort, { once: true })
      child.on('error', error => {
        clearTimeout(timer)
        resolve({ text: tr(`No se pudo ejecutar el comando: ${error.message}`, `Could not run the command: ${error.message}`), isError: true })
      })
      child.on('close', code => {
        clearTimeout(timer)
        ctx.signal.removeEventListener('abort', onAbort)
        const seconds = timeout / 1000
        const status = ctx.signal.aborted
          ? tr('Cancelado por el usuario.', 'Cancelled by the user.')
          : timedOut
            ? tr(`Tiempo agotado tras ${seconds} s; el proceso se detuvo.`, `Timed out after ${seconds} s; the process was stopped.`)
            : tr(`Código de salida: ${code ?? -1}`, `Exit code: ${code ?? -1}`)
        const shown = output.trimEnd() || tr('(sin salida)', '(no output)')
        resolve({ text: truncate(`${shown}\n\n${status}`), isError: timedOut || (code ?? 0) !== 0 })
      })
    })
  },
}

const commandOutput: Tool = {
  kind: 'control',
  schema: {
    name: 'command_output',
    description: 'Read new output from a background process started with run_command(background=true).',
    input_schema: { type: 'object', properties: { id: { type: 'string', description: 'Process id, e.g. "bg1".' } }, required: ['id'] },
  },
  paths: () => [],
  async run(input) {
    const job = background.get(str(input, 'id'))
    if (!job) throw new ToolError(noSuchJob())
    const fresh = job.output.slice(job.read)
    job.read = job.output.length
    return {
      text: truncate(tr(
        `${fresh || '(sin salida nueva)'}\n\nEstado: ${jobState(job)}`,
        `${fresh || '(no new output)'}\n\nState: ${jobState(job)}`,
      )),
    }
  },
}

const stopCommand: Tool = {
  kind: 'control',
  schema: {
    name: 'stop_command',
    description: 'Stop a background process started with run_command(background=true).',
    input_schema: { type: 'object', properties: { id: { type: 'string', description: 'Process id, e.g. "bg1".' } }, required: ['id'] },
  },
  paths: () => [],
  async run(input) {
    const id = str(input, 'id')
    const job = background.get(id)
    if (!job) throw new ToolError(noSuchJob())
    killTree(job.child)
    background.delete(id)
    return { text: tr(`Proceso ${id} detenido.`, `Process ${id} stopped.`) }
  },
}

export const TOOLS: Tool[] = [
  readFile, writeFile, editFile, listDir, globTool, grepTool, findFile, runCommand, commandOutput, stopCommand,
  webSearch, webFetch, osintLookup, osintCatalog,
  openInBrowser, browserRead, browserEval, browserClick, browserConsole,
  findUi, readUi, readSkill, saveSkill, listSkills, deleteSkill, readWebKit, findWebRefs, listTemplates, useTemplate, buildPage,
  remember, forget, listKnowledgeTool, usageStats, exportTraining,
  mcpAdd, mcpList, mcpRemove, mcpTest, mcpTools, mcpCall,
]

export function findTool(name: string): Tool | undefined {
  return TOOLS.find(tool => tool.schema.name === name)
}

/** Run a tool, turning thrown errors into an error result the model can read. */
export async function runTool(tool: Tool, input: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  if ('__invalid_json' in input) {
    return { text: tr('Los argumentos de la herramienta no eran JSON válido. Vuelve a intentarlo.', 'The tool arguments were not valid JSON. Try again.'), isError: true }
  }
  try {
    return await tool.run(input, ctx)
  } catch (error) {
    const message = error instanceof ToolError
      ? error.message
      : tr(`Error inesperado: ${(error as Error).message}`, `Unexpected error: ${(error as Error).message}`)
    return { text: message, isError: true }
  }
}
