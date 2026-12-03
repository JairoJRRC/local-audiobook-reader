# Local Audiobook Reader

Lector personal para estudiar libros técnicos en español. La Mac importa PDFs con texto seleccionable, traduce los bloques con Qwen en Ollama y genera narraciones con Qwen3-TTS y Sohee. La biblioteca se guarda en la Mac.

## Estructura

- `web-local/frontend/` contiene la interfaz Angular.
- `web-local/server/` contiene el servidor Node y la API de avance en SQLite.
- `web-local/workers/` procesa los PDFs y genera la narración con Python.
- `web-local/integrations/` contiene el lector privado para iPhone y los recordatorios de Telegram.
- `web-local/biblioteca/` contiene libros, traducciones, audios y bases de datos locales. Git excluye esta carpeta. En una instalación nueva, el servidor crea el directorio de libros al arrancar.

Consulta la [instalación en macOS](docs/instalacion.md) y la [configuración de Telegram](docs/telegram.md). Los ensayos iniciales de voz y el script `prueba_local.py` son experimentos aparte del lector habitual.
