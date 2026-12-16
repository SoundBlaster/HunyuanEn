# Hunyuan 3D UI Translator

**Английский интерфейс для Tencent Hunyuan 3D Studio в Firefox и Chrome — без переключения языка на сайте, без машинного перевода и без чтения иероглифов.**

## Проблема

Интерфейс [Hunyuan 3D Studio](https://3d.hunyuan.tencent.com/studio/creation/model/high) полностью на китайском. На сайте стоит `translate="no"`, поэтому встроенный переводчик браузера не помогает. Английские строки в приложении формально есть, но в production-сборке язык жёстко зафиксирован на `zh`, и переключателя в интерфейсе нет.

В итоге приходится либо угадывать, что делает кнопка «立即生成», либо каждый раз копировать текст в переводчик.

## Решение

Расширение переводит интерфейс на английский **строгими детерминированными парами строк**, взятыми из официальных языковых ресурсов самого сайта:

- никакого машинного перевода и «примерных» формулировок;
- переводятся кнопки, подписи, подсказки, `placeholder`, `title`, `aria-label` и заголовок страницы;
- поддерживаются динамические шаблоны вроде `今日剩余生成次数：5` → `Remaining generations today: 5`;
- React/SPA-перерисовки обрабатываются через `MutationObserver`;
- переключатель **English / 中文** мгновенно возвращает исходный китайский текст;
- кнопка в popup копирует все ещё непереведённые китайские строки, чтобы быстро дополнить словарь;
- общее ядро для Firefox и Chrome, отличаются только манифесты и адаптер WebExtension API;
- расширение не отправляет данные наружу и не использует сетевые запросы, кроме загрузки собственного локального словаря.

## Быстрый старт

Требуется Node.js 20+ для сборки.

```bash
git clone https://github.com/SoundBlaster/HunyuanEn.git
cd HunyuanEn
node scripts/build.mjs
```

Команда создаёт готовые сборки в `dist/firefox` и `dist/chrome`.

### Firefox (140+)

1. Откройте `about:debugging#/runtime/this-firefox`.
2. Нажмите **Load Temporary Add-on…**.
3. Выберите `dist/firefox/manifest.json`.
4. Откройте [Hunyuan 3D Studio](https://3d.hunyuan.tencent.com/studio/creation/model/high) — интерфейс станет английским автоматически.

### Chrome (109+)

1. Откройте `chrome://extensions`.
2. Включите **Developer mode**.
3. Нажмите **Load unpacked** и выберите папку `dist/chrome`.
4. Откройте [Hunyuan 3D Studio](https://3d.hunyuan.tencent.com/studio/creation/model/high) — интерфейс станет английским автоматически.

Нажмите на иконку расширения в панели браузера, чтобы переключить **English / 中文** или скопировать непереведённые строки.

> Временное расширение Firefox действует до перезапуска. Chrome-сборка из `dist/chrome` работает до обновления/удаления папки.

## Готовые сборки

В GitHub Releases публикуются два архива на версию:

- `hunyuan-3d-ui-translator-firefox-<version>.zip`
- `hunyuan-3d-ui-translator-chrome-<version>.zip`

## Постоянная установка

### Firefox

Обычный Firefox устанавливает постоянно только расширения, подписанные Mozilla. Самый простой способ — подписать приватную сборку (unlisted) через AMO:

1. Получите API key и secret в [AMO Developer Hub](https://addons.mozilla.org/developers/addon/api/key/).
2. Подпишите расширение:

   ```bash
   npx web-ext sign --channel=unlisted \
     --source-dir dist/firefox \
     --api-key=YOUR_API_KEY \
     --api-secret=YOUR_API_SECRET
   ```

3. Установите полученный подписанный `.xpi` в Firefox.

Альтернатива для разработки — Firefox Developer Edition / Nightly с отключённой проверкой подписи (`xpinstall.signatures.required = false`).

### Chrome

Для личной установки используйте **Load unpacked** с папкой `dist/chrome`. Для распространения загрузите `hunyuan-3d-ui-translator-chrome-<version>.zip` в Chrome Web Store Developer Dashboard.

## Использование

- **English interface** — включает перевод.
- Выключение переключателя возвращает исходный китайский интерфейс.
- **Copy untranslated Chinese strings** — собирает китайские строки текущей страницы, которых нет в словаре, и копирует их в буфер обмена. Удобно после входа в аккаунт и перехода по разделам, которые не покрыты публичными бандлами.

## Как устроено

| Путь | Назначение |
| --- | --- |
| `browsers/firefox/manifest.json` | Манифест Firefox MV3 |
| `browsers/chrome/manifest.json` | Манифест Chrome MV3 |
| `shared/webext.js` | Совместимый адаптер `browser`/`chrome` API |
| `content.js` | Перевод текстовых узлов и атрибутов, шаблоны, `MutationObserver`, восстановление исходного текста |
| `translations.json` | Словарь `exact` и `templates` |
| `popup/` | Переключатель языка и сбор непереведённых строк |
| `scripts/build.mjs` | Сборка распакованных версий и zip-архивов для Firefox и Chrome |

Словарь извлечён из встроенных `zh`/`en` ресурсов публичных JS-бандлов сайта; часть строк из ленивых чанков добавлена вручную.

## Обновление словаря

Формат `translations.json`:

```json
{
  "exact": {
    "高模生成": "High-Poly",
    "上传图片": "Upload Image"
  },
  "templates": {
    "今日剩余生成次数：{{count}}": "Remaining generations today: {{count}}"
  }
}
```

- `exact` — точное совпадение текста после `trim`; пробелы по краям сохраняются.
- `templates` — детерминированные шаблоны с именованными плейсхолдерами `{{name}}`; значения подставляются в перевод без догадок.
- После правки `translations.json` пересоберите расширение (`node scripts/build.mjs`) и перезагрузите его в браузере.

## Проверка

```bash
node scripts/build.mjs
npx web-ext lint --source-dir dist/firefox
```

## Ограничения

- Это словарный перевод, а не перевод произвольного текста: строки, отсутствующие в `translations.json`, остаются на китайском — используйте кнопку сбора строк, чтобы их добавить.
- Динамические фразы без шаблона не переводятся.
- После обновления сайта часть строк может измениться; словарь можно расширить вручную или перегенерировать.

## Лицензия

MIT — см. [LICENSE](LICENSE).
