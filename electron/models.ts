import type { ModelInfo } from '../shared/types'
import { isLocal, LOCAL_PREFIX, localModels } from './local'

/**
 * Known DeepSeek models. The interface only ever shows the AbyssCode label;
 * the DeepSeek id is what goes over the wire.
 */
const KNOWN: Record<string, Omit<ModelInfo, 'id'>> = {
  'deepseek-flash': { label: 'AbyssCode V4.1 Flash', vision: true },
  'deepseek-v4-pro': { label: 'AbyssCode V4 Pro', vision: false },
  'deepseek-v4-flash': { label: 'AbyssCode V4 Flash', vision: false },
}

/** Rebrand a DeepSeek model id: `deepseek-v41-flash` → `AbyssCode V4.1 Flash`. */
export function labelFor(id: string): string {
  const known = KNOWN[id]
  if (known) return known.label
  const words = id
    .replace(/^deepseek[-_]?/i, '')
    .split(/[-_]+/)
    .filter(Boolean)
    .map(word => {
      const version = /^v(\d)(\d+)?$/i.exec(word)
      if (version) return `V${version[1]}${version[2] ? `.${version[2]}` : ''}`
      return word.charAt(0).toUpperCase() + word.slice(1)
    })
  return ['AbyssCode', ...words].join(' ')
}

export function modelInfo(id: string): ModelInfo {
  const known = KNOWN[id]
  if (known) return { id, ...known }
  if (isLocal(id)) {
    const name = id.slice(LOCAL_PREFIX.length)
    const label = name === 'AbyssCode-30B-Albitrated' || name === 'AbyssCoder-30B-A3B-IQ3XXS'
      ? 'AbyssCode 30B Albitrated'
      : `AbyssCode Local ${name}`
    return { id, label, vision: false }
  }
  return { id, label: labelFor(id), vision: /vision|vl/i.test(id) }
}

/** Shown until the account's own model list has been fetched. */
const FALLBACK = ['deepseek-flash', 'deepseek-v4-pro']

/**
 * The models the account really has (known ones first), or the fallback pair
 * when the list is not available, then the local models on this PC. The
 * selected model always stays visible.
 */
export function buildCatalog(discovered: string[], selected: string): ModelInfo[] {
  const ids = discovered.length > 0
    ? [...Object.keys(KNOWN).filter(id => discovered.includes(id)), ...discovered.filter(id => !(id in KNOWN))]
    : [...FALLBACK]
  ids.push(...localModels())
  if (!ids.includes(selected)) ids.push(selected)
  return ids.map(modelInfo)
}

export function supportsVision(id: string): boolean {
  return modelInfo(id).vision
}
