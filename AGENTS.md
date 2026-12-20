# AGENTS.md — Правила работы с репозиторием `histo-tma`

## Стек и карта директорий
- **Стек:** React 18, TypeScript, Vite 6, Tailwind CSS 3, `framer-motion`, `lucide-react`, `react-zoom-pan-pinch`.
- **Формат:** Telegram Mini App, сборка с `base: './'`, деплой в GitHub Pages (`gh-pages -d dist`).
- `src/App.tsx` — корневой экран, нижний док, поиск, настройки темы/акцента, запуск квизов и модалок.
- `src/components/` — экраны и модалки:
  - `GoalHubView`, `SectionPageView`, `TheoryReaderView`, `MicroscopeViewerModal`
  - `ExamSimulatorModal`, `SituationalTasksModal`, `BottomSheet`, `ErrorBoundary`
- `src/data/` — крупные базы знаний:
  - `histoData.ts` (препараты, модули), `examQuestionsData.ts` (94 билета), `examContent.ts`
  - `situationalTasks.ts` (55 задач), `electronogramsData.ts` (52 электроннограммы)
  - `glossaryData.tsx`, `sdoTests.ts`, `curriculumConfig.ts`, `curriculumTypes.ts`, `theory/01..05`
- `src/utils/` — расчёт контраста (`colorContrast.ts`) и пресеты анимации (`motion.ts`).
- `public/slides/` — локальные микрофотографии `.webp` (`slide_XX_main.webp`, `slide_XX_detail.webp`).
- `scripts/` — утилиты данных (`enrichHistoData.mjs`, `fetchAtlasImages.mjs`) и гейты (`audit.mjs`, `smoke.mjs`).
- `supabase/schema.sql` — схема БД для прогресса (если используется).

## Экономия токенов и дисциплина контекста
- **Запрещено** читать целиком крупные файлы `src/data/*`, `CURRENT_CODE_DUMP.md`, `TG_EXPORT_*.md` и `package-lock.json`.
- Для поиска используй PowerShell `Select-String` (на Windows нет `rg`), точечный `read_file` с `StartLine`/`EndLine` или программный `npm run audit`.
- **Запрещено** загружать скриншоты в Vision-контекст; скриншоты падений сохраняются только на диск в `audit_screenshots/`.
- Перед крупными задачами сначала фиксируй план; не трогай файлы вне скоупа и не переформатируй несвязанный код.
- Не добавляй лишних зависимостей и не меняй существующие скрипты сборки без прямой задачи.

## Медицинская точность (НГМУ)
- **Никогда не выдумывать** гистологические факты, названия слоёв/структур, окраски, формулировки 94 билетов и 55 ситуационных задач.
- Все текстовые и клинические материалы опираются только на верифицированные материалы кафедры и учебники НГМУ.
- Для локальных микрофотографий в `public/slides/` разрешены все качественные открытые и open-source источники: Wikimedia Commons (Berkshire CC0, Josef Reischig CC BY-SA, Mikael Häggström CC0, Michael Bonert CC BY-SA и др.), NIH / GTEx Portal (Public Domain), OpenStax (CC BY 4.0), University of Michigan Virtual Microscopy / IDR и другие открытые образовательные коллекции с обязательной записью в `ATTRIBUTION.md`.
- Для виртуальной микроскопии (WSI / Deep Zoom) интерактивные университетские атласы (включая `hist.yma.ac.ru` ЯГМУ и открытые WSI-серверы) подключать напрямую через `virtualSlideUrl` (`<iframe>` или официальный DZI/IIIF-стриминг) с явным указанием первоисточника (`virtualSlideSource`) и ссылкой на оригинал — без копирования защищённых `All rights reserved` файлов и гигабайтных `.zif` в репозиторий.
- Если верифицированного снимка нет — оставлять слот со статусом `NEEDS_CAFEDRA_PHOTO`.
- Никаких сгенерированных/синтетических микрофотографий и выдуманных координат пинов/полигонов.

## UI-инварианты (`/unslop`)
- Мобильный вьюпорт **375–430px**, нулевой горизонтальный скролл (`scrollWidth <= innerWidth`).
- Сетка отступов кратна **4px** (`p-*`, `gap-*`), зоны нажатия не менее **44px**.
- Типографика: только веса **400 / 500 / 600** (запрещены `font-bold`, `font-extrabold` / 700–800), **sentence case** без CAPS LOCK заголовков.
- Для всех чисел, счётчиков и таймеров обязателен `tabular-nums`.
- Запрещены hue-градиенты (`bg-gradient-*`, `radial-gradient`), неоновые свечения, `animate-pulse`, `transition-all` и эмодзи в UI-хроме.
- Обязательна честная работа **тёмной**, **светлой** тем и режима **Монохром** с контрастом текста не ниже WCAG AA.

## Обязательный гейт перед деплоем
Перед любым `npm run deploy`, `git push` или сдачей крупной задачи обязательно выполнить:
1. `npm run audit` — 0 ошибок `tsc --noEmit`, чистый `npm run build`, актуальная сводка `AUDIT_REPORT.md` (<= 150 строк).
2. `npm run smoke` — 0 `pageerror`, 0 `console.error`, 0 сетевых `404`, 0 битых `<img>`, все UI-кейсы `PASS`.

## Порядок работы при багах и проверках
- При падении гейта или расхождении данных сначала исправляй первопричину, не маскируй проверки.
- `AUDIT_REPORT.md` и `audit_screenshots/` не коммитятся (указаны в `.gitignore`).
- Если Playwright-браузеры не установлены в окружении, не ставь их без запроса — фиксируй `SKIPPED` в отчёте.
- Любые изменения в `src/data/` проверяй программным пересчётом через `npm run audit`.
- После редактирования `src/data/theory/0*.ts` обязательно запускай `node scripts/gen-theory-meta.mjs` (рассинхрон проверяется в `audit`).
