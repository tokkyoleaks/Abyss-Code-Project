---
name: web-pages
description: Úsala cuando el mensaje pida una página, una web, una landing, un portfolio, un dashboard o una interfaz. Hay dos caminos: adaptar una plantilla completa real (use_template) o montar una desde build_page con piezas reales. Renombrar una plantilla sin tocarla no cuenta.
---

# Páginas web

El modelo local es pequeño y tiende a entregar una plantilla con el nombre cambiado. Por eso la página NO se escribe a mano desde cero. Tienes librerías y plantillas reales en el disco; úsalas.

## Primero decide el camino

- **Sitio completo y profesional rápido** (landing, agencia, portfolio, dashboard): usa una PLANTILLA completa.
  1. `list_templates` para ver las plantillas listas (páginas enteras con cabecera, secciones y estilos).
  2. `use_template` con el número o id para copiarla al espacio de trabajo. Es un sitio real: HTML, CSS, JS e imágenes.
  3. Sírvela en segundo plano (`npx --yes http-server "<carpeta>" -p 8080 -c-1`) y ábrela con `open_in_browser` en http://localhost:8080.
  4. Cambia textos, colores e imágenes con `edit_file`. Nunca la reescribas entera; toca un bloque por edición.

- **Algo a medida o muy concreto**: móntala con `build_page` y mejórala con piezas reales.
  1. Saca del mensaje el nombre, para qué es y las secciones que nombró. Si no dio contenido, no lo inventes: deja la zona dicha como pendiente.
  2. `build_page` con title, tagline, brand, accent y sections. Deja una página completa: cabecera pegada, hero, tarjetas, pie y aparición al hacer scroll (por defecto index.html).
  3. Para cada sección con nombre propio (precios, testimonios, formulario, galería, FAQ) llama a `find_web_refs`. Busca por CONTENIDO: añade palabras como "pricing dark", "hero", "navbar", "contact form". Usa las piezas marcadas **[static]** (HTML/Tailwind puro) en una página de un solo archivo; las **[react]** solo si montas una app con framework.
  4. Sustituye el bloque por la pieza real y adapta su marcado al estilo (colores, tipografía) del resto de la página. Combina piezas de varias librerías; no entregues una página de un solo bloque.
  5. Cambia los textos con `edit_file`, no reescribas desde cero.

## Reglas para ambos caminos

- `read_web_kit` solo marca el nivel de calidad (tipo de letra, movimiento, aire). No se publica cambiándole el nombre.
- Si el usuario pasa un enlace, Discord o una imagen, úsalo. Si no lo pasó, no lo inventes.
- Prohibido "Tool 1", lorem ipsum, placehold.co, example.com y TODO/FIXME: `write_file` y `edit_file` rechazan la página si aparecen.
- Hay iconos SVG reales en el disco (lucide, heroicons, tabler); búscalos con `find_web_refs` y pégalos en línea en vez de cuadros vacíos.
- Mírala en el navegador del panel antes de decir que está lista. Si se ve vacía o rota, corrígela.
