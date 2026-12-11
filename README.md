![AbyssCode](src/assets/logos/logo1.png)

# AbyssCode

Programa para Windows. Escribes en el chat y AbyssCode trabaja en una carpeta de tu PC: lee y escribe archivos, ejecuta comandos y puede abrir lo que está corriendo en el panel de la derecha.

El modelo que usa por defecto se llama AbyssCode 30B Albitrated. Va en el equipo, sin clave y sin internet. Si además quieres un modelo de DeepSeek, la clave se pone en Ajustes, en Conectar API de DeepSeek. La pantalla de inicio no pide esa clave.

Hecho por tokkyo.

## Para usarlo

Hace falta Windows 10 u 11 de 64 bits. Con una NVIDIA de 8 GB y 16 GB de RAM se puede usar. Con menos, va más justo.

1. Instala `AbyssCode-Setup-1.0.0.exe` desde la última versión publicada en GitHub.
2. El modelo pesa unos 11,5 GB. GitHub no acepta un solo archivo de ese tamaño, así que va partido en la misma versión. Baja todas las partes y, en esa carpeta, ejecuta:

```powershell
powershell -ExecutionPolicy Bypass -File .\unir-modelo.ps1
```

3. Mueve `AbyssCode-30B-Albitrated.gguf` a `%LOCALAPPDATA%\AbyssCode\local\models`.
4. AbyssCode habla con el modelo a través de llama.cpp. Copia `llama-server.exe` (la build con CUDA) a `%LOCALAPPDATA%\AbyssCode\local\llama`.

Abre el programa, elige la carpeta del proyecto y escribe. El botón Abyss manda un saludo corto para arrancar la conversación.

## Lo que trae de demon-gpt

Las funciones del otro proyecto que encajan en el escritorio, dentro del proceso principal. La interfaz no cambia: el agente las usa con herramientas.

| Función | Cómo se usa |
| --- | --- |
| Memoria | `remember` guarda lo que le enseñas y entra en todos los mensajes. `list_knowledge` y `forget` lo revisan y lo borran |
| Dataset | `export_training` escribe `training.jsonl` con esos pares, listo para ajustar un modelo |
| Estadísticas | `usage_stats`: mensajes, tokens, latencia media, herramientas y último uso |
| Conectores MCP | `mcp_add`, `mcp_list`, `mcp_test`, `mcp_tools`, `mcp_call` con servidores por comando o por URL |
| Skills propias | `save_skill` escribe una skill reutilizable, `list_skills` y `delete_skill` la gestionan |
| OSINT pasivo | `osint_lookup` con correo, dominio, IP, usuario, teléfono, Discord o wallet, y `osint_catalog` por categorías |
| Navegador del panel | `browser_read`, `browser_eval`, `browser_click`, `browser_console` |
| Buscar archivos | `find_file` por nombre, extensión, tamaño o fecha en escritorio, documentos y descargas |
| Anti-bucle | Si el modelo repite el mismo bloque, se corta solo. No se corta si pediste repetir |

Los datos quedan en `%APPDATA%\AbyssCode`: `knowledge.json`, `stats.json`, `mcp.json` y `skills\`.

Lo que no se trajo, y por qué: la isla o notch es GTK de Linux, el avatar y la voz son interfaz y micrófono, Dota 2 necesita su GSI en el juego, el acceso por móvil abre un servidor en la red local y el modo Claude depende del CLI de Claude Code.

## Para compilarlo

Hace falta Node 22 o más y pnpm.

```powershell
pnpm install
pnpm dist
```

El instalador queda en `release`.

Cuando cambie la app o el modelo, la release se pone al día con:

```powershell
pnpm release
```

Compila, hace el push del código, sube el instalador y las partes del modelo a la versión de GitHub y comprueba que lo descargado tiene el mismo SHA-256 que lo compilado. Hace falta tener `gh auth login` hecho en el equipo. Con `-SkipBuild` solo sube lo que ya está en `release`, y con `-NoModel` no vuelve a subir las partes del modelo cuando solo cambió la app.

---

# AbyssCode

A Windows program. You write in the chat and AbyssCode works in a folder on your PC: it reads and writes files, runs commands, and can open whatever is running in the panel on the right.

The default model is called AbyssCode 30B Albitrated. It runs on the machine, with no key and no internet. If you also want a DeepSeek model, the key goes in Settings, under Connect DeepSeek API. The home screen does not ask for that key.

Made by tokkyo.

## Using it

You need 64-bit Windows 10 or 11. An 8 GB NVIDIA card and 16 GB of RAM is enough to run it. Less than that and it gets tight.

1. Install `AbyssCode-Setup-1.0.0.exe` from the latest GitHub release.
2. The model is about 11.5 GB. GitHub will not take one file that large, so the same release ships it in parts. Download every part and, in that folder, run:

```powershell
powershell -ExecutionPolicy Bypass -File .\unir-modelo.ps1
```

3. Move `AbyssCode-30B-Albitrated.gguf` to `%LOCALAPPDATA%\AbyssCode\local\models`.
4. AbyssCode talks to the model through llama.cpp. Copy `llama-server.exe` (the CUDA build) to `%LOCALAPPDATA%\AbyssCode\local\llama`.

Open the program, pick the project folder and type. The Abyss button sends a short hello to start the conversation.

## What it takes from demon-gpt

The functions of the other project that fit a desktop app, inside the main process. The interface does not change: the agent uses them as tools.

| Feature | How it is used |
| --- | --- |
| Memory | `remember` stores what you teach it and it goes into every message. `list_knowledge` and `forget` review and delete it |
| Dataset | `export_training` writes `training.jsonl` with those pairs, ready for fine-tuning |
| Stats | `usage_stats`: messages, tokens, average latency, tools and last use |
| MCP connectors | `mcp_add`, `mcp_list`, `mcp_test`, `mcp_tools`, `mcp_call` with servers by command or URL |
| Own skills | `save_skill` writes a reusable skill, `list_skills` and `delete_skill` manage it |
| Passive OSINT | `osint_lookup` with email, domain, IP, username, phone, Discord or wallet, and `osint_catalog` by category |
| Panel browser | `browser_read`, `browser_eval`, `browser_click`, `browser_console` |
| Find files | `find_file` by name, extension, size or date in desktop, documents and downloads |
| Anti-loop | If the model repeats the same block, it is cut. Not cut when you asked for a repeat |

Data lives in `%APPDATA%\AbyssCode`: `knowledge.json`, `stats.json`, `mcp.json` and `skills\`.

Not brought over, and why: the island or notch is Linux GTK, the avatar and voice are interface and microphone, Dota 2 needs its in-game GSI, mobile access opens a server on the local network, and the Claude mode depends on the Claude Code CLI.

## Building it

You need Node 22 or newer, and pnpm.

```powershell
pnpm install
pnpm dist
```

The installer is written to `release`.

When the app or the model changes, the release is updated with:

```powershell
pnpm release
```

It builds, pushes the code, uploads the installer and the model parts to the GitHub release, and checks that the download has the same SHA-256 as the build. It needs `gh auth login` on the machine. With `-SkipBuild` it only uploads what is already in `release`, and with `-NoModel` it does not upload the model parts again when only the app changed.
