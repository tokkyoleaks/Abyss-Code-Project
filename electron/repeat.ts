/**
 * Detector de bucles: el modelo a veces se queda repitiendo el mismo trozo.
 * Mira el final del texto; si un bloque se repite seguido varias veces, lo devuelve.
 * Portado de demon-gpt (repeat.rs).
 */

/** Bloque repetido al final de `text`, o null. */
export function looping(text: string): string | null {
  const tail = Array.from(text).slice(-2400)
  const n = tail.length
  for (let p = 12; p <= 600; p++) {
    const reps = p < 40 ? 6 : p < 120 ? 4 : 3
    if (p * reps > n) break
    const block = tail.slice(n - p)
    let same = true
    for (let k = 1; k < reps && same; k++) {
      const other = tail.slice(n - (k + 1) * p, n - k * p)
      if (other.length !== block.length) {
        same = false
        break
      }
      for (let i = 0; i < p; i++) {
        if (other[i] !== block[i]) {
          same = false
          break
        }
      }
    }
    if (!same) continue
    // Una línea de guiones o de símbolos no es un bucle del modelo.
    const letters = block.filter(char => /[\p{L}\p{N}]/u.test(char)).length
    if (letters >= Math.floor(p / 3)) return block.join('')
  }
  return null
}

/** Quita las copias repetidas del final y deja una sola, cortando en frase completa. */
export function cutLoop(text: string, block: string): string {
  let out = text
  while (out.length >= 2 * block.length && out.endsWith(block) && out.slice(0, out.length - block.length).endsWith(block)) {
    out = out.slice(0, out.length - block.length)
  }
  const start = Math.max(0, out.length - block.length)
  const tail = out.slice(start)
  let last = -1
  for (const mark of ['\n', '.', '!', '?']) {
    const at = tail.lastIndexOf(mark)
    if (at > last) last = at
  }
  if (last >= 0) out = out.slice(0, start + last + 1)
  return out
}

/** Si el usuario pidió repetir algo, no se corta. */
export function askedToRepeat(message: string): boolean {
  const text = message.toLowerCase()
  return ['repit', 'repet', 'veces', 'times', 'repeat', 'en bucle', 'una y otra vez'].some(word => text.includes(word))
}
