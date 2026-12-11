// End-to-end check of the built (unpackaged) app against the mock DeepSeek API.
// Drives the real Electron window with Playwright and saves screenshots.
//
//   pnpm build && node scripts/e2e.mjs [screenshot dir]

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const require = createRequire(import.meta.url)
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const SHOTS = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'abyss-e2e-shots'))
const PORT = 8799
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'abyss-e2e-'))
const USER_DATA = path.join(TMP, 'userdata')
const WORKSPACE = path.join(TMP, 'workspace')
const MOCK_LOG = path.join(TMP, 'mock.log')

fs.mkdirSync(SHOTS, { recursive: true })
fs.mkdirSync(USER_DATA, { recursive: true })
fs.mkdirSync(WORKSPACE, { recursive: true })
fs.writeFileSync(path.join(USER_DATA, 'settings.json'), JSON.stringify({ workspace: WORKSPACE }))

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

const mock = spawn(process.execPath, [path.join(ROOT, 'scripts', 'mock-deepseek.mjs'), String(PORT)], {
  env: { ...process.env, MOCK_LOG },
  stdio: 'inherit',
})
process.on('exit', () => mock.kill())
await new Promise(resolve => setTimeout(resolve, 600))

const app = await electron.launch({
  executablePath: require('electron'),
  args: [ROOT],
  env: { ...process.env, ABYSS_API_BASE: `http://127.0.0.1:${PORT}`, ABYSS_USER_DATA: USER_DATA, ABYSS_HIDE_WINDOW: process.env.SHOW_WINDOW ? '0' : '1' },
})
const win = await app.firstWindow()
const errors = []
win.on('pageerror', e => errors.push(String(e)))
win.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
const shot = name => win.screenshot({ path: path.join(SHOTS, `${name}.png`) })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

try {
  // A first launch is in English.
  await win.waitForSelector('text=What are we building today?', { timeout: 20_000 })
  await sleep(700)
  await shot('00-primer-arranque-ingles')
  check('el primer arranque está en inglés', true)

  // The rest of the flow runs in Spanish.
  await win.getByRole('button', { name: 'Settings', exact: true }).click()
  await win.getByRole('tab', { name: 'Language' }).click()
  await win.getByRole('button', { name: /Español/ }).click()
  await win.keyboard.press('Escape')
  await win.waitForSelector('text=¿Qué construimos hoy?', { timeout: 10_000 })
  await sleep(500)
  await shot('01-inicio-sin-conectar')
  check('cambia a español', true)

  // Connect AbyssCode → AbyssCode API
  await win.getByRole('button', { name: 'Connect AbyssCode' }).first().click()
  await win.waitForSelector('[role="dialog"]')
  await win.locator('[role="dialog"]').getByRole('button', { name: 'Connect AbyssCode' }).click()
  await win.getByPlaceholder('Pega tu clave aquí').fill('sk-bad-key-1234567890')
  await win.getByRole('button', { name: 'Conectar', exact: true }).click()
  await win.waitForSelector('text=no es válida', { timeout: 10_000 })
  check('rechaza una clave mala', true)
  await win.getByPlaceholder('Pega tu clave aquí').fill('sk-test-abysscode-1234567890')
  await shot('02-connect-api')
  await win.getByRole('button', { name: 'Conectar', exact: true }).click()
  await win.locator('[role="dialog"]').getByText('Conectado').first().waitFor({ timeout: 10_000 })
  await sleep(400)
  await shot('03-conectado')
  check('conecta con una clave válida', true)
  await win.keyboard.press('Escape')
  await sleep(300)

  // A coding task: write a file and run it, with approvals and the Verificador.
  const box = win.locator('textarea')
  await box.fill('Crea hello.py que imprima hola y ejecútalo')
  await box.press('Enter')
  await win.waitForSelector('text=AbyssCode necesita tu permiso', { timeout: 20_000 })
  await sleep(300)
  await shot('04-permiso-escribir')
  await win.getByRole('button', { name: 'Permitir', exact: true }).click()
  await win.waitForSelector('text=Quiere ejecutar un comando', { timeout: 20_000 })
  await sleep(300)
  await shot('05-permiso-comando')
  await win.getByRole('button', { name: 'Permitir', exact: true }).click()
  await win.waitForSelector('text=Verificador: todo correcto', { timeout: 60_000 })
  await sleep(900)
  await shot('06-tarea-terminada')
  const created = fs.existsSync(path.join(WORKSPACE, 'hello.py'))
  check('crea hello.py en la carpeta de trabajo', created)
  const output = await win.locator('text=hola desde AbyssCode').count()
  check('muestra la salida del comando', output > 0)

  await win.getByRole('button', { name: 'Modelo' }).click()
  await sleep(300)
  await shot('07-selector-modelo')
  const flashLabel = await win.getByText('AbyssCode V4.1 Flash').count()
  check('el selector muestra nombres AbyssCode', flashLabel > 0)
  await win.getByRole('button', { name: 'Máximo' }).click()
  await win.keyboard.press('Escape')
  await win.getByRole('button', { name: 'Permisos' }).click()
  await sleep(300)
  await shot('08-permisos')
  await win.keyboard.press('Escape')

  // Abyss button on a new chat
  await win.getByRole('button', { name: 'Nuevo chat' }).click()
  await sleep(300)
  await win.getByRole('button', { name: 'Abyss', exact: true }).click()
  await win.waitForSelector('text=Soy AbyssCode', { timeout: 20_000 })
  await sleep(900)
  await shot('09-boton-abyss')
  check('el botón Abyss envía el prompt del archivo', true)

  // Plugins: list, then Build Plugin flow and install from the chat
  await win.getByRole('button', { name: 'Plugins' }).click()
  await sleep(400)
  await shot('10-plugins')
  const builtins = (await win.getByText('No AI Slop').count()) > 0 && (await win.getByText('Verificador', { exact: true }).count()) > 0
  check('plugins incluidos cargados (No AI Slop, Verificador)', builtins)
  await win.getByRole('button', { name: /Crear plugin con AbyssCode/ }).click()
  await win.waitForSelector('text=Vamos a crear tu plugin', { timeout: 20_000 })
  // Wait until the reply finished streaming (the send button is back).
  await win.getByRole('button', { name: 'Enviar' }).waitFor({ timeout: 20_000 })
  await box.fill('Un plugin que escriba comentarios en español')
  await box.press('Enter')
  await sleep(300)
  await shot('11a-build-plugin-respuesta')
  await win.getByRole('button', { name: 'Instalar plugin' }).waitFor({ timeout: 20_000 })
  await sleep(600)
  await shot('11-build-plugin')
  await win.getByRole('button', { name: 'Instalar plugin' }).click()
  await win.waitForSelector('text=Instalado', { timeout: 10_000 })
  check('instala el plugin creado en el chat', fs.existsSync(path.join(USER_DATA, 'plugins', 'comentarios-claros.lua')))
  await sleep(500)
  await shot('12-plugin-instalado')

  // Slash commands from plugins
  await win.getByRole('button', { name: 'Nuevo chat' }).click()
  await box.fill('/')
  await sleep(300)
  await shot('13-comandos')
  check('comandos de plugins con /', (await win.getByText('/comenta').count()) > 0 && (await win.getByText('/limpiar').count()) > 0)
  await box.fill('')

  // Full access: no approval; stop a running command; the chat keeps working afterwards.
  await win.getByRole('button', { name: 'Permisos' }).click()
  await win.getByRole('button', { name: /Acceso total/ }).click()
  await box.fill('Ejecuta algo lento')
  await box.press('Enter')
  await win.getByText('Start-Sleep -Seconds 30').first().waitFor({ timeout: 15_000 })
  const approvalShown = await win.getByText('AbyssCode necesita tu permiso').count()
  check('acceso total no pide permiso', approvalShown === 0)
  await sleep(1_500)
  await win.getByRole('button', { name: 'Detener' }).click()
  await win.getByText('Cancelado').first().waitFor({ timeout: 15_000 })
  await win.getByRole('button', { name: 'Enviar' }).waitFor({ timeout: 15_000 })
  await shot('14a-detenido')
  check('detener corta el comando', true)
  await box.fill('hola otra vez')
  await box.press('Enter')
  await win.getByText('Recibí: hola otra vez').first().waitFor({ timeout: 15_000 })
  check('el chat sigue funcionando tras detener', true)
  await win.getByRole('button', { name: 'Permisos' }).click()
  await win.getByRole('button', { name: /^Preguntar/ }).click()

  // Attachments: an image and a .lua file
  const png = path.join(ROOT, 'resources', 'icons', 'icon1.png')
  const lua = path.join(TMP, 'script.lua')
  fs.writeFileSync(lua, 'print("hola desde lua")\n')
  await win.getByRole('button', { name: 'Nuevo chat' }).click()
  await win.locator('input[type=file]').setInputFiles([png, lua])
  await win.getByText('script.lua').first().waitFor({ timeout: 10_000 })
  await box.fill('Mira estos archivos')
  await sleep(300)
  await shot('14b-adjuntos')
  await box.press('Enter')
  await win.getByText('Recibí: Mira estos archivos').first().waitFor({ timeout: 15_000 })
  await win.getByRole('button', { name: 'Enviar' }).waitFor({ timeout: 15_000 })
  await sleep(500)
  await shot('14c-adjuntos-enviados')
  // The last request may be the title one, so look for the chat request that carried them.
  const requests = fs.readFileSync(MOCK_LOG, 'utf8').trim().split('\n').map(l => JSON.parse(l))
  check('envía la imagen y el .lua al modelo', requests.some(r => r.images === 1 && r.files === 1))

  // Settings: logos, credits, language
  await win.getByRole('button', { name: 'Ajustes' }).click()
  await win.getByRole('tab', { name: 'Logos' }).click()
  await win.getByRole('button', { name: /04/ }).click()
  await sleep(500)
  await shot('14-logos')
  const saved = JSON.parse(fs.readFileSync(path.join(USER_DATA, 'settings.json'), 'utf8'))
  check('guarda el logo elegido', saved.logo === 4)
  await win.getByRole('tab', { name: 'Créditos' }).click()
  await sleep(400)
  await shot('15-creditos')
  check('créditos', (await win.getByText('bzonka').count()) > 0 && (await win.getByText('tokkyo', { exact: true }).count()) > 0)
  await win.getByRole('tab', { name: 'Idioma' }).click()
  await win.getByRole('button', { name: /English/ }).click()
  await sleep(400)
  await shot('16-ingles')
  check('cambia a inglés', (await win.getByText('Settings', { exact: true }).count()) > 0)

  // Plugins, their commands and the models follow the language.
  await win.getByRole('tab', { name: 'Plugins' }).click()
  await win.getByText('Direct answers and clean code', { exact: false }).first().waitFor({ timeout: 10_000 })
  await sleep(300)
  await shot('16a-plugins-ingles')
  const englishPlugins =
    (await win.getByText('Verifier', { exact: true }).count()) > 0 &&
    (await win.getByText('Writes helpful code comments.').count()) > 0 &&
    (await win.getByText('Respuestas directas', { exact: false }).count()) === 0
  check('los plugins se muestran en inglés', englishPlugins)
  await win.keyboard.press('Escape')
  await win.getByRole('button', { name: 'New chat' }).click()
  await box.fill('/')
  await sleep(300)
  await shot('16c-comandos-ingles')
  const englishCommands =
    (await win.getByText('/comment', { exact: true }).count()) > 0 &&
    (await win.getByText('/clean', { exact: true }).count()) > 0 &&
    (await win.getByText('Rewrite your last answer without filler').count()) > 0 &&
    (await win.getByText('/limpiar', { exact: true }).count()) === 0
  check('los comandos de plugins en inglés', englishCommands)
  await box.fill('')
  await win.getByRole('button', { name: 'Model' }).click()
  await sleep(300)
  await shot('16b-modelos-ingles')
  check('las descripciones de los modelos en inglés', (await win.getByText('Fast and sees images', { exact: false }).count()) > 0)
  await win.keyboard.press('Escape')

  // And back to Spanish.
  await win.getByRole('button', { name: 'Settings', exact: true }).click()
  await win.getByRole('tab', { name: 'Language' }).click()
  await win.getByRole('button', { name: /Español/ }).click()
  await win.getByRole('tab', { name: 'Plugins' }).click()
  await win.getByText('Respuestas directas', { exact: false }).first().waitFor({ timeout: 10_000 })
  check('los plugins vuelven a español', (await win.getByText('Verificador', { exact: true }).count()) > 0)
  await win.keyboard.press('Escape')
  await sleep(300)
  await shot('17-final')

  const log = fs.readFileSync(MOCK_LOG, 'utf8').trim().split('\n').map(l => JSON.parse(l))
  const bad = log.filter(e => e.problems.length)
  check(`todas las peticiones a la API son válidas (${log.length})`, bad.length === 0, bad.map(b => b.problems.join(', ')).join(' | '))
  check('la API recibe el esfuerzo elegido', log.some(e => e.effort === 'max'))
} catch (error) {
  check('flujo completo', false, String(error))
  await shot('error').catch(() => {})
} finally {
  check('sin errores en la consola', errors.length === 0, errors.slice(0, 3).join(' | '))
  await app.close().catch(() => {})
  mock.kill()
  const failed = results.filter(r => !r.ok).length
  console.log(`\n${results.length - failed}/${results.length} comprobaciones OK · capturas en ${SHOTS}`)
  process.exitCode = failed ? 1 : 0
}
