---
name: web-pages
description: Úsala cuando el mensaje pida una página, una web, una landing, un portfolio o una interfaz. La página se escribe entera con build_page y se mejora con piezas reales. Renombrar una plantilla no cuenta.
---

# Páginas web

El modelo local es pequeño y tiende a entregar una plantilla con el nombre cambiado. Por eso la página no se escribe a mano: se genera con build_page y después se adapta.

1. Antes de escribir nada, saca del mensaje del usuario el nombre, para qué es, y las secciones que nombró. Si no dio contenido, no lo inventes: la zona queda dicha como pendiente.
2. Llama a build_page con title, tagline, brand, accent y sections. Eso deja una página completa: cabecera pegada, hero con degradado, tarjetas, pie y aparición al hacer scroll. Escribe el archivo (por defecto index.html).
3. Cambia los textos con edit_file. No reescribas la página desde cero: en cada edición toca un bloque.
4. Llama a find_web_refs para las secciones que pida con nombre propio (precios, testimonios, formulario, galería) y sustituye ese bloque por la pieza real, adaptando el marcado al estilo de la página.
5. Si el usuario pasa un enlace, Discord o una imagen, úsalo. Si no lo pasó, no lo inventes. Prohibido "Tool 1", lorem, placehold.co y example.com; write_file rechaza la página si aparecen.
6. Sírvela con un servidor local en segundo plano y ábrela con open_in_browser. Mírala antes de decir que está lista: si se ve vacía o rota, corrígela.
