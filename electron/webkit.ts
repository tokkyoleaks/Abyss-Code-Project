import fs from 'node:fs'
import path from 'node:path'
import { tr } from './i18n'
import { RESOURCES } from './paths'
import type { Tool } from './tools'

/** The finished page the model must copy before it changes a word. */
export const readWebKit: Tool = {
  kind: 'control',
  schema: {
    name: 'read_web_kit',
    description:
      'Read the built-in web page: a complete animated landing (nav, hero, marquee, cards, closing band, footer) in one HTML file. ' +
      'Call this before writing any website, landing, portfolio or interface. ' +
      'Copy the file into the project, then change the words, colors and sections to match the request. Keep the layout, type and motion.',
    input_schema: { type: 'object', properties: {} },
  },
  paths: () => [],
  async run() {
    const file = path.join(RESOURCES, 'web-kit', 'page.html')
    try {
      const html = fs.readFileSync(file, 'utf8')
      return {
        text: tr(
          'Esta es la página base. Cópiala entera al proyecto como index.html. Después cambia los textos, el nombre y los colores a lo que pidió el usuario. No borres la navegación, el hero, el movimiento, las tarjetas ni el cierre. Si hace falta otra sección, clona una que ya exista.\n\n' + html,
          'This is the base page. Copy it whole into the project as index.html. Then change the words, the name and the colors to what the user asked. Do not remove the nav, the hero, the motion, the cards or the close. If another section is needed, clone one that already exists.\n\n' + html,
        ),
      }
    } catch {
      return { text: tr(`No encuentro la página base en ${file}.`, `The base page was not found at ${file}.`), isError: true }
    }
  },
}
