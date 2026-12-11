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
