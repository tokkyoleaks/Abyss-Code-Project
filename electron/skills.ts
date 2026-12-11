import fs from 'node:fs'
import path from 'node:path'
import type { SkillEntry } from '../shared/types'
import { tr } from './i18n'
import { RESOURCES, userPath } from './paths'
import { getSettings, updateSettings } from './settings'
import type { Tool } from './tools'

/** The GitHub toolkits on the desktop: REA, ReVa, IDAPython and BLA. */
const BUNDLED_ROOT = 'C:\\Users\\tokky\\Desktop\\Tools para AbyssCode'
const SKIP_DIR = new Set(['node_modules', '.git', 'dist', 'coverage', 'ctf-pwn', 'ctf-crypto'])

const MAX_TOTAL = 8_000

/** Skills that AbyssCode writes itself, kept apart from the bundled ones. */
export function ownSkillsDir(): string {
  return userPath('skills')
}

export function saveSkillFile(name: string, description: string, body: string): string {
  const slug = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'skill'
  const dir = path.join(ownSkillsDir(), slug)
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'SKILL.md')
  const front = `---\nname: ${slug}\ndescription: ${description.replace(/\s+/g, ' ').trim().slice(0, 200)}\n---\n\n`
  fs.writeFileSync(file, front + body.trim() + '\n', 'utf8')
  return file
}


function skillName(file: string, text: string): string {
  const named = text.match(/^name:\s*(.+)$/m)
  if (named?.[1]) return named[1].trim().slice(0, 80)
  return path.basename(path.dirname(file))
}

function collect(dir: string): string[] {
  const direct = path.join(dir, 'SKILL.md')
  if (fs.existsSync(direct)) return [direct]
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const found: string[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const file = path.join(dir, entry.name, 'SKILL.md')
    if (fs.existsSync(file)) found.push(file)
    if (found.length >= 40) break
  }
  return found
}

export function addSkillsFrom(dir: string): SkillEntry[] {
  const current = getSettings().skills
  const known = new Set(current.map(skill => skill.file))
  const added: SkillEntry[] = []
  for (const file of collect(dir)) {
    if (known.has(file)) continue
    let text = ''
    try { text = fs.readFileSync(file, 'utf8') } catch { continue }
    added.push({
      id: `${Date.now().toString(36)}-${added.length}-${path.basename(path.dirname(file))}`.slice(0, 60),
      name: skillName(file, text),
      file,
      enabled: true,
    })
  }
  updateSettings({ skills: [...current, ...added] })
  return added
}

export function setSkillEnabled(id: string, enabled: boolean): void {
  updateSettings({
    skills: getSettings().skills.map(skill => (skill.id === id ? { ...skill, enabled } : skill)),
  })
}

export function removeSkill(id: string): void {
  updateSettings({ skills: getSettings().skills.filter(skill => skill.id !== id) })
}

function walkSkills(dir: string, out: string[]): void {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (SKIP_DIR.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkSkills(full, out)
    else if (entry.name === 'SKILL.md' && !full.includes(`${path.sep}.cursor-plugin${path.sep}`) && !full.includes(`${path.sep}commit${path.sep}`)) out.push(full)
  }
}

function entryFor(file: string): SkillEntry | null {
  let text = ''
  try { text = fs.readFileSync(file, 'utf8') } catch { return null }
  const name = skillName(file, text)
  return { id: `bundled-${name}`, name, file, enabled: true }
}

/** Register the desktop toolkits and the skills that ship with the app. */
export function ensureBundledSkills(): void {
  const files: string[] = []
  const builtin = path.join(RESOURCES, 'skills')
  if (fs.existsSync(builtin)) walkSkills(builtin, files)
  if (fs.existsSync(BUNDLED_ROOT)) walkSkills(BUNDLED_ROOT, files)
  const current = getSettings().skills
  const known = new Set(current.map(skill => skill.file))
  const names = new Set(current.map(skill => skill.name))
  const added: SkillEntry[] = []
  for (const file of files) {
    const entry = entryFor(file)
    if (!entry || known.has(entry.file) || names.has(entry.name)) continue
    known.add(entry.file)
    names.add(entry.name)
    added.push(entry)
  }
  if (added.length) updateSettings({ skills: [...current, ...added] })
}

function blurb(file: string): string {
  let text = ''
  try { text = fs.readFileSync(file, 'utf8') } catch { return '' }
  const folded = text.match(/^description:\s*>-?\s*\n([\s\S]*?)\n(?:\w|---)/m)
  const source = folded?.[1]?.replace(/\s+/g, ' ') ?? text.match(/^description:\s*(.+)$/m)?.[1] ?? ''
  return source.trim().slice(0, 160)
}

/** A short index. The model loads a full skill with read_skill only when the task needs it. */
export function skillsPrompt(): string {
  const lines: string[] = []
  let used = 0
  for (const skill of getSettings().skills) {
    if (!skill.enabled || used >= MAX_TOTAL) continue
    const line = `- ${skill.name}: ${blurb(skill.file)}`
    lines.push(line)
    used += line.length
  }
  if (lines.length === 0) return ''
  return '<skills>\nSkills disponibles. Si la tarea es una página, una web, una landing o cualquier interfaz, llama primero a read_skill con name web-pages y sigue ese archivo. No entregues una página de una sola pasada. Para analizar un binario, Ghidra, IDA o endurecer un programa propio, llama a read_skill con la skill que encaje.\n' + lines.join('\n') + '\n</skills>'
}

export function readSkillText(name: string): string | null {
  const skill = getSettings().skills.find(item => item.enabled && item.name === name)
  if (!skill) return null
  try {
    return fs.readFileSync(skill.file, 'utf8').replace(/^---[\s\S]*?---\s*/, '').trim().slice(0, 14_000)
  } catch {
    return null
  }
}

export const readSkill: Tool = {
  kind: 'control',
  schema: {
    name: 'read_skill',
    description:
      'Load one installed skill before a task it covers: reverse-engineer-anything, reverse-engineering, binary-triage, deep-analysis, idapython, pyghidra-scripting, blind-llm-agents (harden your own program), and the others listed in the prompt. ' +
      'Pass the skill name exactly.',
    input_schema: {
      type: 'object',
      properties: { name: { type: 'string', description: 'Skill name, e.g. reverse-engineer-anything or blind-llm-agents.' } },
      required: ['name'],
    },
  },
  paths: () => [],
  async run(input) {
    const name = String(input.name ?? '').trim()
    const text = readSkillText(name)
    if (!text) return { text: tr(`No hay una skill activa llamada "${name}".`, `No active skill named "${name}".`), isError: true }
    return { text }
  },
}

export const saveSkill: Tool = {
  kind: 'write',
  schema: {
    name: 'save_skill',
    description:
      'Save a reusable skill (a short Markdown procedure) that AbyssCode can load later with read_skill. ' +
      'Write it once a task showed a way of working worth repeating: steps, commands, traps to avoid. ' +
      'Keep it under 120 lines and write the body in the user language.',
    input_schema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Skill name, e.g. "deploy-static-site" or "parse-pcap".' },
        description: { type: 'string', description: 'One line: when this skill applies.' },
        body: { type: 'string', description: 'Markdown body with the steps, without frontmatter.' },
      },
      required: ['name', 'description', 'body'],
    },
  },
  paths: () => [],
  async run(input) {
    const name = String(input.name ?? '').trim()
    const description = String(input.description ?? '').trim()
    const body = String(input.body ?? '').trim()
    if (!name || !description || !body) {
      return { text: tr('Faltan name, description o body.', 'name, description or body is missing.'), isError: true }
    }
    const file = saveSkillFile(name, description, body)
    addSkillsFrom(ownSkillsDir())
    return { text: tr(`Skill guardada en ${file}. Ya aparece en la lista de skills.`, `Skill saved to ${file}. It is already in the skill list.`) }
  },
}

export const listSkills: Tool = {
  kind: 'read',
  schema: {
    name: 'list_skills',
    description: 'List the installed skills with their state and where each file lives.',
    input_schema: { type: 'object', properties: {} },
  },
  paths: () => [],
  async run() {
    const skills = getSettings().skills
    if (skills.length === 0) return { text: tr('No hay skills instaladas.', 'No skills installed.') }
    return {
      text: skills.map(skill => `- ${skill.name}${skill.enabled ? '' : tr(' (apagada)', ' (off)')}: ${skill.file}`).join('\n'),
    }
  },
}

export const deleteSkill: Tool = {
  kind: 'write',
  schema: {
    name: 'delete_skill',
    description: 'Remove a skill written by AbyssCode. The folder moves to the trash instead of being erased.',
    input_schema: {
      type: 'object',
      properties: { name: { type: 'string', description: 'Skill name exactly as listed.' } },
      required: ['name'],
    },
  },
  paths: () => [],
  async run(input) {
    const name = String(input.name ?? '').trim()
    const skill = getSettings().skills.find(item => item.name === name)
    if (!skill) return { text: tr(`No hay ninguna skill llamada "${name}".`, `There is no skill named "${name}".`), isError: true }
    const dir = path.dirname(skill.file)
    if (!dir.startsWith(ownSkillsDir())) {
      return { text: tr('Esa skill viene con la app o de tus carpetas: apágala en Ajustes, no la borres desde aquí.', 'That skill comes with the app or from your folders: turn it off in Settings instead of deleting it here.'), isError: true }
    }
    const trash = path.join(userPath('skills-papelera'), `${path.basename(dir)}-${Date.now()}`)
    fs.mkdirSync(path.dirname(trash), { recursive: true })
    fs.renameSync(dir, trash)
    removeSkill(skill.id)
    return { text: tr(`Skill "${name}" movida a ${trash}.`, `Skill "${name}" moved to ${trash}.`) }
  },
}

