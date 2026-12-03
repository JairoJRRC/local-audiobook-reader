# Local Audiobook Reader

Aplicación local de lectura y escucha. Angular muestra la biblioteca, Node sirve la web y la API, y los procesos Python extraen, traducen y narran. El árbol activo está en `web-local/`. Consulta `docs/instalacion.md` para los pasos completos y `docs/telegram.md` para el bot.

## Entorno y verificación

- Usa macOS con Apple Silicon, Node.js 22 con `node:sqlite` y Python 3.12.
- Desde `web-local/`, ejecuta `npm ci`, `npm run build` y `npm test`. `npm start` sirve la biblioteca en el puerto 4180 de loopback.
- Para importar, instala `workers/requirements.txt` en `../.venv-qwen` o configura `READER_PYTHON`. Arranca Ollama con `qwen3.8:27b-mlx` disponible. La conexión predeterminada es local en el puerto 11434.
- La narración usa `workers/section-audio.py`, MLX-Audio y el modelo Qwen3-TTS 0.6B CustomVoice 8-bit ya descargado. La voz es Sohee.
- Usa `tests/fixtures/libro-sintetico.pdf` y un directorio temporal para pruebas de importación, avance o audio. Define `READER_LIBRARY_ROOT` y `READING_PROGRESS_DB` para aislar los datos y usa un puerto distinto al de los servicios activos.

## Código y datos locales

- `frontend/` contiene Angular. `server/` contiene las rutas HTTP, la cola de importación y SQLite. `workers/` contiene los procesos Python. `integrations/` contiene el proxy privado y Telegram.
- `web-local/biblioteca/` es la biblioteca real. Incluye PDFs, traducciones, audio, `progress.sqlite` y `telegram-reminders.sqlite`. Git la excluye. Conserva identificadores de libro y archivos ya procesados al hacer cambios en el código.
- Mantén la carga de PDFs en la Mac. La vista de lectura y el proxy privado no aceptan cargas. El proxy solo admite los equipos y el libro configurados localmente.
- El token de Telegram se guarda en el Llavero. Usa la configuración de ejemplo vacía y evita incorporar al historial tokens, bases SQLite, IP de dispositivos, archivos de configuración privados, modelos, registros o contenido de libros.
