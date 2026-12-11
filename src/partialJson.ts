const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' }

/**
 * Read the top-level fields of a JSON object that is still streaming in.
 * A string cut off halfway keeps what has arrived, so tool arguments such as
 * a file's content can be shown while the model is still writing them.
 */
export function parsePartialObject(raw: string): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  let i = raw.indexOf('{')
  if (i < 0) return out
  i++
  const skipSpace = () => {
    while (i < raw.length && /\s/.test(raw[i]!)) i++
  }

  const readString = (): { value: string; done: boolean } => {
    i++
    let value = ''
    while (i < raw.length) {
      const c = raw[i]!
      if (c === '"') {
        i++
        return { value, done: true }
      }
      if (c === '\\') {
        const next = raw[i + 1]
        if (next === undefined) break
        if (next === 'u') {
          const hex = raw.slice(i + 2, i + 6)
          if (hex.length < 4) break
          value += String.fromCharCode(parseInt(hex, 16))
          i += 6
          continue
        }
        value += ESCAPES[next] ?? next
        i += 2
        continue
      }
      value += c
      i++
    }
    i = raw.length
    return { value, done: false }
  }

  /** Numbers, booleans, null, arrays and objects: only taken once they are complete. */
  const readOther = (): { value: unknown; done: boolean } => {
    const start = i
    let depth = 0
    let inString = false
    for (; i < raw.length; i++) {
      const c = raw[i]!
      if (inString) {
        if (c === '\\') i++
        else if (c === '"') inString = false
      } else if (c === '"') inString = true
      else if (c === '[' || c === '{') depth++
      else if (c === ']' || c === '}') {
        if (depth === 0) break
        depth--
      } else if (c === ',' && depth === 0) break
    }
    if (i >= raw.length) return { value: undefined, done: false }
    try {
      return { value: JSON.parse(raw.slice(start, i)), done: true }
    } catch {
      return { value: undefined, done: false }
    }
  }

  while (i < raw.length) {
    skipSpace()
    if (raw[i] !== '"') break
    const key = readString()
    if (!key.done) break
    skipSpace()
    if (raw[i] !== ':') break
    i++
    skipSpace()
    if (i >= raw.length) break
    const field = raw[i] === '"' ? readString() : readOther()
    if (field.value !== undefined) out[key.value] = field.value
    if (!field.done) break
    skipSpace()
    if (raw[i] !== ',') break
    i++
  }
  return out
}
