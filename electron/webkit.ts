import fs from 'node:fs'
import path from 'node:path'
import { tr } from './i18n'
import { RESOURCES } from './paths'
import type { Tool } from './tools'

/** Quality reference only. The delivered page is built from the web libraries. */
export const readWebKit: Tool = {
  kind: 'control',
  schema: {
    name: 'read_web_kit',
    description:
      'Read the built-in page only as a quality reference: type, motion, spacing. ' +
      'Do not publish it with the names swapped. A website is built from find_web_refs pieces, not from this file alone.',
    input_schema: { type: 'object', properties: {} },
  },
  paths: () => [],
  async run() {
    const file = path.join(RESOURCES, 'web-kit', 'page.html')
    try {
      const html = fs.readFileSync(file, 'utf8')
      return {
        text: tr(
          'Referencia de calidad, no la página a entregar. Quédate con el tipo de letra, el movimiento y el aire. El contenido sale de find_web_refs. Prohibido publicar esto cambiando solo el nombre, con "Tool 1", enlaces inventados o placehold.co.\n\n' + html,
          'A quality reference, not the page to ship. Keep the type, the motion and the spacing. The content comes from find_web_refs. Do not publish this file with the name changed, with "Tool 1", invented links or placehold.co.\n\n' + html,
        ),
      }
    } catch {
      return { text: tr(`No encuentro la página base en ${file}.`, `The base page was not found at ${file}.`), isError: true }
    }
  },
}
