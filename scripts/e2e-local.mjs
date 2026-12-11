// End-to-end check of the built app against the local model (llama-server + GGUF).
// Needs %LOCALAPPDATA%\AbyssCode\local\llama\llama-server.exe and a model in ...\local\models.
//
//   pnpm build && node scripts/e2e-local.mjs [model id] [screenshot dir]

import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const require = createRequire(import.meta.url)
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const MODEL = process.argv[2] ?? 'local/AbyssCoder-30B-A3B-IQ3XXS'
const SHOTS = path.resolve(process.argv[3] ?? path.join(os.tmpdir(), 'abyss-e2e-local-shots'))
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'abyss-e2e-local-'))
const USER_DATA = path.join(TMP, 'userdata')
const WORKSPACE = path.join(TMP, 'workspace')

fs.mkdirSync(SHOTS, { recursive: true })
fs.mkdirSync(USER_DATA, { recursive: true })
fs.mkdirSync(WORKSPACE, { recursive: true })
// No key on purpose: a local model must work without one. The Verificador is off to keep the run short.
fs.writeFileSync(path.join(USER_DATA, 'settings.json'), JSON.stringify({
  language: 'es', model: MODEL, access: 'full', workspace: WORKSPACE, plugins: { verificador: false },
}))

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const app = await electron.launch({
  executablePath: require('electron'),
  args: [ROOT],
  env: { ...process.env, ABYSS_USER_DATA: USER_DATA, ABYSS_HIDE_WINDOW: process.env.SHOW_WINDOW ? '0' : '1' },
})
const win = await app.firstWindow()
const errors = []
win.on('pageerror', e => errors.push(String(e)))
win.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
const shot = name => win.screenshot({ path: path.join(SHOTS, `${name}.png`) })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

try {
  await win.waitForSelector('text=¿Qué construimos hoy?', { timeout: 20_000 })
  check('sin clave, el inicio no pide conectar', await win.getByText('Conecta AbyssCode').count() === 0)

  await win.getByRole('button', { name: 'Modelo' }).click()
  await sleep(300)
  await shot('01-selector-modelo-local')
  check('el selector muestra el modelo local', await win.getByText(`AbyssCode Local ${MODEL.slice('local/'.length)}`).count() > 0)
  await win.keyboard.press('Escape')

  const started = Date.now()
  const box = win.locator('textarea')
  await box.fill(
    'Crea hola.py con una función saludar(nombre) documentada, una lista de 5 nombres y un bucle que los salude a todos, ' +
    'y que al final imprima exactamente "hola desde AbyssCode local". Después ejecútalo con python para comprobarlo.',
  )
  await box.press('Enter')

  const file = path.join(WORKSPACE, 'hola.py')
  const deadline = Date.now() + 15 * 60_000
  // While the model writes the file, its code shows up in the card, growing, before the file exists.
  const seen = new Set()
  let shotTaken = false
  while (Date.now() < deadline) {
    const writing = win.locator('text=/Escribiendo… \\d+ líneas/')
    if (!fs.existsSync(file) && await writing.count() > 0) {
      const lines = Number(/(\d+)/.exec(await writing.first().textContent() ?? '')?.[1] ?? 0)
      seen.add(lines)
      if (lines >= 12 && !shotTaken) {
        shotTaken = true
        await shot('02-escribiendo-en-directo')
      }
    }
    const done = fs.existsSync(file) && await win.locator('text=hola desde AbyssCode local').count() > 1
    const failed = await win.locator('text=/modelo local (no responde|se cerró|tardó)/').count() > 0
    if (done || failed) break
    await sleep(150)
  }
  check('muestra el código mientras lo escribe', seen.size > 2, `contador visto: ${[...seen].join(', ')} líneas`)
  // Let the final answer finish streaming.
  await win.waitForSelector('button[aria-label="Detener"], button[aria-label="Stop"]', { state: 'detached', timeout: 5 * 60_000 }).catch(() => {})
  await sleep(1_000)
  await shot('03-tarea-local')
  check('crea hola.py con el modelo local', fs.existsSync(file), `${Math.round((Date.now() - started) / 1000)} s`)
  if (fs.existsSync(file)) console.log(fs.readFileSync(file, 'utf8'))
  check('muestra la salida del comando', await win.locator('text=hola desde AbyssCode local').count() > 1)
  check('sin errores en la interfaz', errors.length === 0, errors.slice(0, 3).join(' | '))
} catch (error) {
  await shot('99-error').catch(() => {})
  check('el flujo termina sin excepciones', false, String(error))
} finally {
  await app.close()
  fs.rmSync(TMP, { recursive: true, force: true })
}

const failed = results.filter(r => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} correctas · capturas en ${SHOTS}`)
process.exit(failed ? 1 : 0)
