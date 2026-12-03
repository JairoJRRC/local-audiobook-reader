# Recordatorio privado de lectura por Telegram

1. Desde Telegram, abre [@BotFather](https://t.me/BotFather), envía `/newbot` y crea un bot dedicado. No uses un bot integrado con otros servicios.
2. En Terminal de la Mac mini ejecuta `/usr/bin/security add-generic-password -a bot -s 'Audiolibro Local Telegram' -w`. Deja `-w` al final y no escribas el token como argumento. Cuando Terminal pida la contraseña, pega ahí el token y confírmalo. No lo mandes por chat ni lo guardes en el proyecto.
3. Dentro de `web-local`, ejecuta `node integrations/telegram-reminder.mjs pair`. Abre en tu Telegram privado el enlace que imprime Terminal y pulsa **Iniciar** antes de cinco minutos. No compartas ese enlace temporal. Si macOS lo pide, da permiso al comando de lectura del Llavero desde esa sesión.
4. `node integrations/telegram-reminder.mjs status` muestra si el chat quedó vinculado, si se pausó y el estado del último horario. No envía mensajes. `pause` y `resume` suspenden o restablecen el envío sin cambiar el horario; `unpair` elimina el destino local, sin borrar el historial de envíos ni el token del Llavero.

## Servicio local

Para dejarlo como proceso persistente de la sesión de macOS, iniciar `/opt/homebrew/bin/node integrations/telegram-reminder.mjs run` mediante LaunchAgent, con una ruta absoluta al script. Ajustes:

- `READING_TELEGRAM_BOOK_ID`: ID del único libro seleccionado (el SHA-256 usado por la biblioteca).
- `READING_TELEGRAM_READER_URL`: opcional, base privada Tailscale del lector. Previsualizaciones de enlaces desactivadas.
- `READING_TELEGRAM_OLLAMA_MODEL`: opcional, modelo local ya instalado que prepara una sola frase breve desde la traducción. El adelanto se guarda en SQLite; si no hay traducción suficiente o falla Ollama se usa el título disponible.
- `READER_LIBRARY_ROOT` y `READING_PROGRESS_DB`: solo si la biblioteca ya los usa. Deben coincidir con el lector.

Los horarios son **08:00, 13:00 y 19:00 de Lima**. No envía nada antes del vínculo ni recupera horarios perdidos; hay una tolerancia local de cinco minutos después de cada hora. La Mac debe estar despierta, con el agente ejecutándose, acceso al Llavero e internet. Si Telegram no confirma el envío, el estado queda **sin confirmar** y no se repite ese horario para evitar duplicados. No se necesita un servidor público ni webhooks.

La app guarda el chat autorizado y estado de envíos en `biblioteca/telegram-reminders.sqlite` con permisos de usuario. Solo manda el mensaje final al chat privado vinculado, nunca el PDF, audios, notas ni historial detallado. Toda preparación ocurre en la Mac. Referencia: [Telegram Bot API](https://core.telegram.org/bots/api).
