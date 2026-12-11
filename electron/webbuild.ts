import fs from 'node:fs'
import path from 'node:path'
import { tr } from './i18n'
import type { Tool } from './tools'

/**
 * Builds a finished page when the model cannot be trusted to write one.
 * The 30B local model, squeezed to ~3 bits, invents "Tool 1" and placeholder
 * links. This assembles a real dark landing with motion, and then the model
 * only has to change the words.
 */

function escape(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function slug(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'seccion'
}

function parseList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(item => String(item).trim()).filter(Boolean)
  if (typeof value === 'string') return value.split(/[,;\n]/).map(item => item.trim()).filter(Boolean)
  return []
}

function palette(accent: string): { a: string; b: string; glow: string } {
  const clean = /^#?[0-9a-f]{6}$/i.test(accent.trim()) ? accent.trim().replace('#', '') : '7b3ff2'
  return { a: `#${clean}`, b: '#22d3ee', glow: 'rgba(123,63,242,0.35)' }
}

const CSS = (p: { a: string; b: string; glow: string }) => `:root{
  --bg:#07070a; --panel:#0c0c11; --line:rgba(255,255,255,.08); --fg:#f5f5f7;
  --muted:#9b9ba6; --accent:${p.a}; --accent2:${p.b}; --glow:${p.glow};
  --radius:18px; --max:1120px;
}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.65 "Inter","Segoe UI",system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased;overflow-x:hidden}
a{color:inherit;text-decoration:none}
img{max-width:100%;display:block}
.aurora{position:fixed;inset:-30% -10%;z-index:0;pointer-events:none;filter:blur(70px);opacity:.55}
.aurora span{position:absolute;display:block;border-radius:50%;mix-blend-mode:screen}
.aurora .one{width:52vw;height:52vw;left:-8vw;top:-6vw;background:radial-gradient(circle at 30% 30%,var(--accent),transparent 62%);animation:drift1 26s ease-in-out infinite alternate}
.aurora .two{width:44vw;height:44vw;right:-6vw;top:8vh;background:radial-gradient(circle at 60% 40%,var(--accent2),transparent 62%);animation:drift2 32s ease-in-out infinite alternate}
.aurora .three{width:38vw;height:38vw;left:28vw;bottom:-14vw;background:radial-gradient(circle at 50% 50%,#ff4d9d,transparent 65%);opacity:.55;animation:drift3 38s ease-in-out infinite alternate}
@keyframes drift1{from{transform:translate3d(0,0,0) scale(1)}to{transform:translate3d(6vw,4vh,0) scale(1.15)}}
@keyframes drift2{from{transform:translate3d(0,0,0) scale(1.1)}to{transform:translate3d(-7vw,6vh,0) scale(.95)}}
@keyframes drift3{from{transform:translate3d(0,0,0) scale(.95)}to{transform:translate3d(4vw,-6vh,0) scale(1.12)}}
.grain{position:fixed;inset:0;z-index:1;pointer-events:none;opacity:.05;background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3'/></filter><rect width='160' height='160' filter='url(%23n)'/></svg>")}
.wrap{position:relative;z-index:2;max-width:var(--max);margin:0 auto;padding:0 24px}
header.nav{position:sticky;top:0;z-index:20;backdrop-filter:blur(18px) saturate(140%);background:rgba(7,7,10,.62);border-bottom:1px solid var(--line)}
.nav-in{max-width:var(--max);margin:0 auto;padding:14px 24px;display:flex;align-items:center;gap:28px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;letter-spacing:-.02em;font-size:17px}
.mark{width:26px;height:26px;border-radius:9px;background:linear-gradient(135deg,var(--accent),var(--accent2));box-shadow:0 0 24px var(--glow)}
nav.links{display:flex;gap:22px;margin-left:auto;font-size:14.5px;color:var(--muted)}
nav.links a{transition:color .18s ease}
nav.links a:hover{color:var(--fg)}
.cta{display:inline-flex;align-items:center;gap:8px;padding:10px 18px;border-radius:12px;font-size:14.5px;font-weight:600;background:linear-gradient(135deg,var(--accent),#a855f7);color:#fff;box-shadow:0 10px 30px -10px var(--glow);transition:transform .18s ease,box-shadow .18s ease}
.cta:hover{transform:translateY(-2px);box-shadow:0 16px 40px -12px var(--glow)}
.hero{padding:clamp(72px,12vh,140px) 0 64px;text-align:center}
.eyebrow{display:inline-flex;align-items:center;gap:8px;padding:7px 14px;border:1px solid var(--line);border-radius:999px;font-size:12.5px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);background:rgba(255,255,255,.03)}
.dot{width:6px;height:6px;border-radius:50%;background:var(--accent2);box-shadow:0 0 12px var(--accent2);animation:pulse 2.4s ease-in-out infinite}
@keyframes pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(.75)}}
h1{margin:22px auto 0;max-width:16ch;font-size:clamp(2.6rem,6.4vw,4.6rem);line-height:1.03;letter-spacing:-.045em;font-weight:700}
h1 em{font-style:normal;background:linear-gradient(105deg,var(--accent) 0%,#c084fc 45%,var(--accent2) 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
.lede{margin:22px auto 0;max-width:56ch;color:var(--muted);font-size:clamp(1rem,1.6vw,1.16rem)}
.actions{margin-top:34px;display:flex;gap:12px;justify-content:center;flex-wrap:wrap}
.ghost{display:inline-flex;align-items:center;gap:8px;padding:10px 18px;border-radius:12px;font-size:14.5px;font-weight:600;border:1px solid var(--line);background:rgba(255,255,255,.03);transition:background .18s ease,transform .18s ease}
.ghost:hover{background:rgba(255,255,255,.07);transform:translateY(-2px)}
.stats{margin:58px auto 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:1px;background:var(--line);border:1px solid var(--line);border-radius:var(--radius);overflow:hidden;max-width:760px}
.stat{background:var(--panel);padding:20px 18px;text-align:center}
.stat b{display:block;font-size:1.6rem;letter-spacing:-.02em}
.stat span{font-size:12.5px;color:var(--muted);text-transform:uppercase;letter-spacing:.1em}
.section{padding:clamp(56px,9vh,104px) 0}
.head{max-width:640px;margin-bottom:44px}
.head h2{margin:0 0 12px;font-size:clamp(1.7rem,3.2vw,2.4rem);letter-spacing:-.035em;line-height:1.15}
.head p{margin:0;color:var(--muted)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(258px,1fr));gap:18px}
.card{position:relative;padding:26px 24px 28px;border:1px solid var(--line);border-radius:var(--radius);background:linear-gradient(180deg,rgba(255,255,255,.045),rgba(255,255,255,.012));overflow:hidden;transition:transform .28s cubic-bezier(.22,1,.36,1),border-color .28s ease}
.card::after{content:"";position:absolute;inset:-1px;border-radius:inherit;background:radial-gradient(420px circle at var(--mx,50%) var(--my,0%),rgba(168,85,247,.18),transparent 60%);opacity:0;transition:opacity .3s ease;pointer-events:none}
.card:hover{transform:translateY(-5px);border-color:rgba(168,85,247,.4)}
.card:hover::after{opacity:1}
.badge{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--accent2);margin-bottom:14px}
.card h3{margin:0 0 8px;font-size:1.08rem;letter-spacing:-.015em}
.card p{margin:0;color:var(--muted);font-size:14.5px}
.card .arrow{margin-top:18px;font-size:13.5px;color:var(--fg);opacity:.5;transition:opacity .2s ease,transform .2s ease}
.card:hover .arrow{opacity:1;transform:translateX(4px)}
.empty{padding:56px 28px;text-align:center;border:1px dashed rgba(255,255,255,.14);border-radius:var(--radius);background:rgba(255,255,255,.02)}
.empty h3{margin:0 0 8px;font-size:1.15rem}
.empty p{margin:0 auto;max-width:44ch;color:var(--muted);font-size:14.5px}
footer.foot{margin-top:60px;border-top:1px solid var(--line);padding:34px 0 44px;color:var(--muted);font-size:13.5px}
.foot-in{max-width:var(--max);margin:0 auto;padding:0 24px;display:flex;gap:18px;flex-wrap:wrap;align-items:center;justify-content:space-between}
.reveal{opacity:0;transform:translateY(20px);transition:opacity .7s cubic-bezier(.22,1,.36,1),transform .7s cubic-bezier(.22,1,.36,1)}
.reveal.in{opacity:1;transform:none}
@media (max-width:720px){
  nav.links{display:none}
  .nav-in{padding:12px 18px}
  .stats{grid-template-columns:1fr 1fr}
  .hero{padding-top:56px}
}
@media (prefers-reduced-motion:reduce){
  *{animation:none!important;transition:none!important}
  .reveal{opacity:1;transform:none}
}`

export interface PageOptions {
  title: string
  tagline: string
  accent: string
  items: string[]
  sections: string[]
  brand: string
}

export function buildPageHtml(opts: PageOptions): string {
  const p = palette(opts.accent)
  const brand = escape(opts.brand || opts.title)
  const items = opts.items.length > 0 ? opts.items : []
  const cards = items.length > 0
    ? `<div class="grid">${items.map((item, index) => `
        <article class="card reveal" style="transition-delay:${Math.min(index * 70, 420)}ms">
          <span class="badge">${escape(opts.sections[0] ?? 'Item')}</span>
          <h3>${escape(item)}</h3>
          <p>${escape(tr('Descripción pendiente. Se escribe aquí.', 'Description pending. It goes here.'))}</p>
          <div class="arrow">${escape(tr('Abrir', 'Open'))} →</div>
        </article>`).join('')}
      </div>`
    : `<div class="empty reveal">
        <h3>${escape(tr('Todavía no hay nada publicado', 'Nothing published yet'))}</h3>
        <p>${escape(tr('Esta zona está preparada para el contenido que vayas añadiendo.', 'This area is ready for the content you add.'))}</p>
      </div>`

  const extra = opts.sections.slice(1).map(section => `
    <section class="section" id="${slug(section)}">
      <div class="head reveal">
        <h2>${escape(section)}</h2>
        <p>${escape(tr('Sección lista para rellenar.', 'Section ready to fill in.'))}</p>
      </div>
      <div class="empty reveal"><h3>${escape(section)}</h3><p>${escape(tr('Contenido pendiente.', 'Content pending.'))}</p></div>
    </section>`).join('')

  const nav = opts.sections.slice(0, 4).map(section => `<a href="#${slug(section)}">${escape(section)}</a>`).join('')

  return `<!doctype html>
<html lang="${tr('es', 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(opts.title)}</title>
<meta name="description" content="${escape(opts.tagline)}">
<style>${CSS(p)}</style>
</head>
<body>
<div class="aurora" aria-hidden="true"><span class="one"></span><span class="two"></span><span class="three"></span></div>
<div class="grain" aria-hidden="true"></div>

<header class="nav">
  <div class="nav-in">
    <a class="brand" href="#top"><span class="mark"></span>${brand}</a>
    <nav class="links">${nav}</nav>
    <a class="cta" href="#${slug(opts.sections[0] ?? 'contenido')}">${escape(tr('Ver contenido', 'See content'))}</a>
  </div>
</header>

<main id="top">
  <div class="wrap">
    <section class="hero">
      <span class="eyebrow"><span class="dot"></span>${escape(brand)}</span>
      <h1>${escape(opts.title)}<em>.</em></h1>
      <p class="lede">${escape(opts.tagline)}</p>
      <div class="actions">
        <a class="cta" href="#${slug(opts.sections[0] ?? 'contenido')}">${escape(tr('Empezar', 'Get started'))}</a>
        <a class="ghost" href="#${slug(opts.sections[opts.sections.length - 1] ?? 'contenido')}">${escape(tr('Saber más', 'Learn more'))}</a>
      </div>
      <div class="stats reveal">
        <div class="stat"><b>${items.length || 0}</b><span>${escape(tr('Elementos', 'Items'))}</span></div>
        <div class="stat"><b>${opts.sections.length}</b><span>${escape(tr('Secciones', 'Sections'))}</span></div>
        <div class="stat"><b>100</b><span>${escape(tr('Responsive', 'Responsive'))}</span></div>
      </div>
    </section>

    <section class="section" id="${slug(opts.sections[0] ?? 'contenido')}">
      <div class="head reveal">
        <h2>${escape(opts.sections[0] ?? tr('Contenido', 'Content'))}</h2>
        <p>${escape(tr('Lo último, listo para abrir.', 'The latest, ready to open.'))}</p>
      </div>
      ${cards}
    </section>
    ${extra}
  </div>
</main>

<footer class="foot">
  <div class="foot-in">
    <span>© ${new Date().getFullYear()} ${brand}</span>
    <span>${escape(tr('Hecho con AbyssCode', 'Made with AbyssCode'))}</span>
  </div>
</footer>

<script>
const io = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (entry.isIntersecting) { entry.target.classList.add('in'); io.unobserve(entry.target) }
  }
}, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' })
document.querySelectorAll('.reveal').forEach(el => io.observe(el))
document.querySelectorAll('.card').forEach(card => {
  card.addEventListener('pointermove', event => {
    const box = card.getBoundingClientRect()
    card.style.setProperty('--mx', (event.clientX - box.left) + 'px')
    card.style.setProperty('--my', (event.clientY - box.top) + 'px')
  })
})
</script>
</body>
</html>
`
}

/** Junk that marks a page as unfinished. */
const JUNK: Array<{ test: RegExp; es: string; en: string }> = [
  { test: /Tool\s*1\b/i, es: 'contiene "Tool 1"', en: 'contains "Tool 1"' },
  { test: /lorem ipsum/i, es: 'contiene texto de relleno lorem ipsum', en: 'contains lorem ipsum filler' },
  { test: /placehold\.co/i, es: 'usa imágenes de placehold.co', en: 'uses placehold.co images' },
  { test: /example\.com/i, es: 'usa enlaces de example.com', en: 'uses example.com links' },
  { test: /\bTODO\b|\bFIXME\b/, es: 'tiene TODO o FIXME', en: 'has TODO or FIXME' },
]

/** Only the unfinished-template markers, translated. */
export function pageJunk(html: string): string[] {
  return JUNK.filter(marker => marker.test.test(html)).map(marker => tr(marker.es, marker.en))
}

export function pageProblems(html: string): string[] {
  const problems: string[] = pageJunk(html)
  const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  if (text.length < 320) {
    problems.push(tr(`el texto visible es de solo ${text.length} caracteres; una página real necesita contenido`, `the visible text is only ${text.length} characters; a real page needs content`))
  }
  const sections = (html.match(/<section\b/gi) ?? []).length
  if (sections < 2) problems.push(tr('tiene menos de dos <section>', 'has fewer than two <section> blocks'))
  if (!/@keyframes|transition:|animation:/i.test(html)) problems.push(tr('no tiene animación ni transición', 'has no animation or transition'))
  if (!/<style|stylesheet/i.test(html)) problems.push(tr('no tiene estilos propios', 'has no styles of its own'))
  return problems
}

export const buildPage: Tool = {
  kind: 'write',
  schema: {
    name: 'build_page',
    description:
      'Write a complete, finished page (dark, animated, responsive, real CSS, no placeholders) and save it. ' +
      'Use this FIRST for any website, landing, portfolio or tool page instead of writing HTML by hand. ' +
      'Then change the words with edit_file if the user wants something different.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Page title, shown big in the hero, e.g. "ETYN Leaks".' },
        tagline: { type: 'string', description: 'One sentence under the title.' },
        brand: { type: 'string', description: 'Name in the top bar. Optional, defaults to the title.' },
        accent: { type: 'string', description: 'Accent color as hex, e.g. "#7b3ff2". Optional.' },
        sections: { type: 'array', items: { type: 'string' }, description: 'Section names in order, e.g. ["Tools","Guides","About"].' },
        items: { type: 'array', items: { type: 'string' }, description: 'Card titles for the first section. Leave empty if the user still has no content.' },
        output: { type: 'string', description: 'File to write, relative to the workspace. Defaults to index.html.' },
      },
      required: ['title', 'tagline'],
    },
  },
  paths: (input, ws) => [path.resolve(ws, String(input.output ?? 'index.html'))],
  async run(input, ctx) {
    const title = String(input.title ?? '').trim()
    const tagline = String(input.tagline ?? '').trim()
    if (!title || !tagline) {
      return { text: tr('Faltan title o tagline. Sin ellos la página sale vacía.', 'title or tagline is missing. Without them the page comes out empty.'), isError: true }
    }
    const sections = parseList(input.sections)
    const items = parseList(input.items)
    const html = buildPageHtml({
      title,
      tagline,
      brand: String(input.brand ?? '').trim() || title,
      accent: String(input.accent ?? '').trim(),
      sections: sections.length > 0 ? sections : [tr('Contenido', 'Content')],
      items,
    })
    const output = String(input.output ?? 'index.html').trim() || 'index.html'
    const file = path.resolve(ctx.workspace, output)
    await fs.promises.mkdir(path.dirname(file), { recursive: true })
    await fs.promises.writeFile(file, html, 'utf8')
    return {
      text: tr(
        `Página escrita en ${file} (${html.split('\n').length} líneas): cabecera, hero, ${sections.length || 1} secciones, pie y movimiento. ` +
        `Ábrela con open_in_browser (sírvela antes con un servidor local) y cambia los textos con edit_file, no la reescribas desde cero.`,
        `Page written to ${file} (${html.split('\n').length} lines): header, hero, ${sections.length || 1} sections, footer and motion. ` +
        `Open it with open_in_browser (serve it first with a local server) and change the words with edit_file, not by rewriting it from scratch.`,
      ),
    }
  },
}
