import type { OutgoingAttachment } from '@shared/types'

const TEXT_EXT = new Set([
  'txt', 'md', 'markdown', 'rst', 'log', 'csv', 'tsv',
  'lua', 'luau', 'py', 'pyw', 'ipynb', 'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'json', 'jsonc', 'json5',
  'html', 'htm', 'css', 'scss', 'sass', 'less', 'vue', 'svelte', 'astro',
  'c', 'h', 'cpp', 'cc', 'cxx', 'hpp', 'hh', 'cs', 'java', 'kt', 'kts', 'scala', 'go', 'rs', 'rb', 'php',
  'swift', 'm', 'mm', 'dart', 'r', 'jl', 'pl', 'ex', 'exs', 'erl', 'hs', 'clj', 'zig', 'nim', 'v', 'sol',
  'sh', 'bash', 'zsh', 'fish', 'ps1', 'psm1', 'psd1', 'bat', 'cmd',
  'yml', 'yaml', 'toml', 'ini', 'cfg', 'conf', 'env', 'properties', 'xml', 'svg', 'sql', 'graphql', 'gql',
  'gradle', 'cmake', 'mk', 'dockerfile', 'gitignore', 'gitattributes', 'editorconfig', 'lock',
])
const TEXT_NAMES = new Set(['dockerfile', 'makefile', 'license', 'readme', 'procfile', 'gemfile', 'rakefile'])
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp'])

export const MAX_TEXT_BYTES = 512 * 1024
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024
const MAX_IMAGE_SIDE = 1600

export type AttachmentError = { kind: 'too-big' | 'unsupported'; name: string }

export function isImage(file: File): boolean {
  return IMAGE_TYPES.has(file.type) || /\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name)
}

export function isText(file: File): boolean {
  const lower = file.name.toLowerCase()
  const ext = lower.includes('.') ? lower.split('.').pop()! : ''
  return TEXT_EXT.has(ext) || TEXT_NAMES.has(lower) || file.type.startsWith('text/')
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/** Downscale large images so they stay light for the model; small PNG/JPEG pass through unchanged. */
async function prepareImage(file: File): Promise<{ data: string; mediaType: string }> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height))
  const passthrough = scale === 1 && file.size < 3 * 1024 * 1024 && (file.type === 'image/png' || file.type === 'image/jpeg')
  if (passthrough) {
    bitmap.close()
    const url = await readAsDataUrl(file)
    return { data: url.slice(url.indexOf(',') + 1), mediaType: file.type }
  }
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const keepAlpha = file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/gif'
  const mediaType = keepAlpha ? 'image/png' : 'image/jpeg'
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('canvas'))), mediaType, 0.88))
  const url = await readAsDataUrl(blob)
  return { data: url.slice(url.indexOf(',') + 1), mediaType }
}

export async function readAttachment(file: File): Promise<OutgoingAttachment | AttachmentError> {
  if (isImage(file)) {
    if (file.size > MAX_IMAGE_BYTES) return { kind: 'too-big', name: file.name }
    try {
      const { data, mediaType } = await prepareImage(file)
      return { name: file.name, kind: 'image', data, mediaType, size: file.size }
    } catch {
      return { kind: 'unsupported', name: file.name }
    }
  }
  if (isText(file)) {
    if (file.size > MAX_TEXT_BYTES) return { kind: 'too-big', name: file.name }
    const data = await file.text()
    if (data.includes('\u0000')) return { kind: 'unsupported', name: file.name }
    return { name: file.name, kind: 'text', data, size: file.size }
  }
  return { kind: 'unsupported', name: file.name }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1048576).toFixed(1)} MB`
}
