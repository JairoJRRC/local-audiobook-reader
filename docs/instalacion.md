# Instalación en macOS

La configuración verificada usa macOS con Apple Silicon, Node.js 22 con `node:sqlite` y Python 3.12. Para importar PDFs se usan PDFKit y PyMuPDF. La narración usa MLX-Audio y la herramienta `afconvert` de macOS.

## Abrir una biblioteca nueva

Desde `web-local/`:

```sh
npm ci
npm run build
npm test
npm start
```

Abre `http://127.0.0.1:4180/` en la Mac. La compilación funciona con `biblioteca/` vacía o ausente. La app usa `web-local/biblioteca/` para libros y SQLite. El progreso se inicializa cuando se consulta o se registra actividad.

## Importar y traducir

Desde `web-local/`, crea el entorno Python e instala las dependencias:

```sh
python3.12 -m venv ../.venv-qwen
../.venv-qwen/bin/python -m pip install -r workers/requirements.txt
```

Puedes indicar otro ejecutable de Python en `READER_PYTHON` al arrancar el servidor.

Instala Ollama, arráncalo y comprueba que `ollama list` muestre `qwen3.8:27b-mlx`, el modelo que usa esta versión. La conexión de traducción usa `http://127.0.0.1:11434`. El modelo se instala en Ollama por separado. El código del proyecto no incluye sus pesos.

Agrega un PDF con texto seleccionable desde la biblioteca. Las páginas se publican conforme se traducen. Las páginas sin texto extraíble se marcan para revisión.

## Narrar con Sohee

El trabajador usa `mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit`. Con internet, descarga el modelo una vez en la caché local. Desde `web-local/`:

```sh
HF_HOME="$PWD/../.hf-qwen" ../.venv-qwen/bin/python -c   'from huggingface_hub import snapshot_download; snapshot_download("mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit")'
```

Después puedes iniciar la narración en modo offline:

```sh
HF_HOME="$PWD/../.hf-qwen" HF_HUB_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 \
  ../.venv-qwen/bin/python -B -u workers/section-audio.py
```

El trabajador usa la misma biblioteca del servidor. Si ajustas `READER_LIBRARY_ROOT`, usa el mismo valor en ambos procesos.

## Vistas locales y acceso privado

La vista de lectura local se inicia con:

```sh
READER_PORT=4182 READER_PREVIEW=1 npm start
```

Para configurar el proxy opcional del iPhone, copia `config/local.example.json` como `reader-iphone-private.json` en `web-local/`, o indica su ruta mediante `READER_IPHONE_CONFIG`. Configura el identificador del libro en `bookId` y las direcciones de los dispositivos que autorizas en `ips`. Arranca `node integrations/reader-iphone.mjs` con `READER_TAIL_IP` configurada con la dirección Tailscale de la Mac. El proxy escucha en el puerto 4183, deriva la lectura hacia 4182 y admite guardar avance del libro autorizado.

Los puntos de entrada en la raíz de `web-local/` conservan la compatibilidad con los servicios de macOS instalados antes del cambio de carpetas.

## Telegram

Consulta [cómo configurar el bot y su servicio](telegram.md).
