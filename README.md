# АрхивФото < 250 КБ — пакетное сжатие фото из ZIP, RAR, 7Z и TAR в браузере

**Онлайн-версия (бесплатно, без сервера и регистрации):**  
👉 **[https://arhiv-foto-250kb.netlify.app/](https://arhiv-foto-250kb.netlify.app/)**

![АрхивФото < 250 КБ](./og-preview.png)

Веб-приложение для пакетного сжатия фотографий внутри архивов **ZIP, RAR (RAR4 / RAR5), 7Z, TAR, TAR.GZ, CAB, ISO**, а также целых папок и отдельных картинок. Каждая фотография гарантированно уменьшается **строго меньше 250 КБ** (или любого заданного лимита от 10 КБ до 10 МБ) с полным сохранением структуры папок, русских названий и сопутствующих файлов.

## Быстрые режимы онлайн

- 📦 [Сжать фото из любых архивов ZIP / RAR / 7Z до 250 КБ](https://arhiv-foto-250kb.netlify.app/)
- 🗜️ [Сжать фото внутри RAR и RAR5 без WinRAR](https://arhiv-foto-250kb.netlify.app/rar-photo-compressor/)
- 🎯 [Сжать фото строго до 100 КБ](https://arhiv-foto-250kb.netlify.app/szhat-foto-do-100kb/)
- 📱 [Конвертировать HEIC с iPhone в JPG до 250 КБ](https://arhiv-foto-250kb.netlify.app/heic-v-jpg/)
- 🛡️ [Уменьшить фото и сканы для Госуслуг и анкет (< 200 КБ, 100% локально)](https://arhiv-foto-250kb.netlify.app/foto-dlya-gosuslug/)
- 🛒 [Пакетное сжатие каталогов товаров для Wildberries, Ozon и Авито](https://arhiv-foto-250kb.netlify.app/foto-dlya-marketpleysov/)

---

## Возможности и технологии

- **100% client-side (без бэкенда):** файлы не отправляются на сторонние серверы и не ограничены серверными лимитами веса.
- **7-Zip 24.09 WebAssembly (`7z-wasm`) в Web Worker:** zero-copy чтение архивов через Emscripten `WORKERFS`, поддержка RAR4/RAR5, 7Z, ZIP, TAR.GZ и архивов с паролем.
- **Автоопределение русской кодировки ZIP:** анализ Central Directory (bit 11 GPBF) с автоматическим переключением `-mcp=866` / `-mcp=1251` — без «кракозябр» в кириллических путях из Windows.
- **Умное сжатие строго `< 250 КБ`:**
  - Порог `249 000 байт` (~243 КБ в Проводнике Windows) — гарантированно проходит и десятичную, и двоичную валидацию.
  - Ступенчатое масштабирование (halving 50%) + бинарный поиск качества JPEG/WebP в `OffscreenCanvas` / `<canvas>`.
  - Учёт EXIF-ориентации портретов (`imageOrientation: 'from-image'`) и заливка прозрачности PNG белым фоном при конвертации в JPEG.
  - Поддержка `JPG`, `PNG`, `WebP`, `AVIF`, `BMP`, `GIF`, а также ленивое декодирование `HEIC/HEIF` (`heic2any`) и `TIFF` (`UTIF`).
- **Сборка итогового ZIP (`fflate`):** уже сжатые JPEG/WebP пакуются без лишнего пересжатия (`level: 0`), структура папок и не-графические файлы сохраняются.

---

## Локальный запуск (Windows / macOS / Linux)

Сборка (Node.js / Webpack) не требуется — проект полностью статический.

**Windows:** дважды нажмите `Запустить.bat`.  
**Любая ОС (Python 3):**
```bash
python server.py
```
Откроется `http://127.0.0.1:8765`.

---

*Client-side archive photo compressor (ZIP, RAR/RAR5, 7Z, TAR, HEIC, TIFF -> `< 250 KB`) built with 7-Zip WebAssembly, fflate, and HTML5 Canvas.*
