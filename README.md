# SpotRead

**SpotRead** — локальное desktop-приложение (MCP-брокер контекста), которое передаёт выбранные открытые вкладки вашего редактора кода в ИИ-ассистенты (**Gemini**, **Perplexity**, **Claude** и любые локальные MCP-клиенты).

### Зачем это нужно (коротко)
- **Несохранённые правки в реальном времени:** ИИ читает актуальный буфер VS Code без необходимости постоянно нажимать `Cmd+S`.
- **Точечный контроль вместо доступа ко всей папке:** по умолчанию ничего не выбрано — вы сами отмечаете галочкой 1–5 нужных вкладок (лимит 32 вкладки / 256 КБ с индикатором объёма и примерных токенов).
- **Один контекст — разные ИИ:** можно одновременно подключить Gemini, Perplexity и Claude, разрешать или блокировать чтение для каждого отдельно и в любой момент нажать **Pause all** / **Revoke all** в трее.
- **Только чтение и без лишних зависимостей:** ядро на чистом Node.js/Electron без сторонних npm-пакетов; ИИ не может менять файлы, запускать команды или читать неотмеченные вкладки.

---

## Установка (macOS)

Подробная пошаговая памятка: [docs/install-macos.md](docs/install-macos.md)

Откройте **Apple → Об этом Mac** и скачайте установщик под свой процессор (клонировать репозиторий не нужно):

| Процессор Mac | Установщик (0.3.0 Preview) |
| --- | --- |
| Apple Silicon (M1–M4) | [SpotRead-0.3.0-macOS-arm64.pkg](https://github.com/iaozharovskiy/Spot_read/releases/download/v0.3.0/SpotRead-0.3.0-macOS-arm64.pkg) |
| Intel | [SpotRead-0.3.0-macOS-x64.pkg](https://github.com/iaozharovskiy/Spot_read/releases/download/v0.3.0/SpotRead-0.3.0-macOS-x64.pkg) |

[Релиз v0.3.0](https://github.com/iaozharovskiy/Spot_read/releases/tag/v0.3.0) · [SHA-256](https://github.com/iaozharovskiy/Spot_read/releases/download/v0.3.0/SHA256SUMS.txt)

> **Важно:** preview-пакеты пока не подписаны Developer ID и не нотариализованы Apple. Если macOS предупредит о неизвестном разработчике — не отключайте системную защиту без понимания рисков. Для проверки используйте тестовые проекты без реальных секретов.

1. Запустите `.pkg`, завершите установку и откройте **SpotRead Preview** из «Программ».
2. Откройте **Settings → Run access test** — встроенный тест на синтетическом файле проверит приватный режим, чтение и паузу (аккаунт ИИ не требуется).
3. Закрытие окна сворачивает SpotRead в строку меню (иконка в трее). Для полного выхода выберите **Quit SpotRead**.

---

## Быстрый старт и использование

### 1. Подключите VS Code
1. В SpotRead откройте **Settings → Show extensions** и установите `SpotRead-VSCode.vsix` в VS Code (**Extensions → … → Install from VSIX…**).
2. В SpotRead нажмите **Pair** рядом с **VS Code**, скопируйте одноразовый код.
3. В VS Code нажмите `⌘⇧P` → **SpotRead: Pair with Desktop** и вставьте код (никогда не отправляйте код в чат).

### 2. Подключите ИИ-клиент
- **Gemini CLI:** нажмите **Auto-Configure** в карточке **Gemini** — SpotRead сам аккуратно обновит `~/.gemini/settings.json` (создав резервную копию `.bak`) с запуском через встроенный Electron (`ELECTRON_RUN_AS_NODE=1`, глобальный `node` не нужен). Перезапустите Gemini CLI.
- **Perplexity Desktop:** нажмите **Auto-Configure** в карточке **Perplexity** (или **Copy JSON** / **Create default config**, если приложение не найдено в стандартной папке). Перезапустите Perplexity.
- **Gemini Web / Perplexity Web:** включите тумблер **Web Access** — поднимется локальный MCP Streamable HTTP (`127.0.0.1`) с персональным capability-токеном (и опциональным Quick Tunnel через `cloudflared`). Скопируйте URL кнопкой **Copy … Web URL**.
- **Claude Desktop:** установите `SpotRead-Claude.mcpb` из **Settings → Show extensions** и вставьте код из **Pair** рядом с **Claude Desktop**.

### 3. Выберите вкладки и выдайте доступ
1. Отметьте нужные файлы в списке **Open tabs** (вверху показан объём и примерное число токенов относительно лимита 256 КБ).
2. Нажмите **Allow reading** / **Share selection** напротив нужного ИИ-клиента.
3. Попросите ассистента прочитать выбранные файлы. После правки в VS Code без сохранения следующий запрос вернёт свежий текст.
4. Нажмите **Pause all** (в том числе мгновенно и без зависания для Web-клиентов) или **Revoke all**, чтобы закрыть доступ.

---

## Безопасность и ограничения
- **Read-only MCP API:** только `list_selected_sources`, `read_source` и `read_selected_sources` — без записи, произвольных путей и выполнения команд.
- **Явное согласие:** добавление новой вкладки, перезапуск клиента или закрытие вкладки сбрасывает активное разрешение.
- **Приватность:** токены и коды спаривания маскируются (`sr_***`) и не попадают в логи/ошибки. Помните, что переданный текст отправляется провайдеру выбранного ИИ и не удаляется из истории чата после отзыва прав.
- **Совместимость:** подробная матрица проверенных платформ и клиентов — в [docs/compatibility.md](docs/compatibility.md).

---

## Сборка и тесты из исходников

Нужен Mac (Apple Silicon), Node 24, Swift, Xcode Command Line Tools, `zip`/`unzip`. `npm install` не требуется — скрипты скачивают фиксированные релизные архивы с проверкой SHA-256.

```bash
cache="$(mktemp -d)"
bash scripts/build-mac.sh "$cache"
node --test tests/{settings,health,mcp,lifecycle,context,bridge,autoconfig,http-mcp}.cjs
bash scripts/preview.sh "$cache" darwin-arm64
```

Собранное dev-приложение появляется в `dist/SpotRead.app`, установщики — в `dist/installers`.

[Архитектура (ADR 003)](docs/adr/003-local.md) · [Чеклист тестирования](docs/testing.md) · [Безопасность](SECURITY.md) · [Участие в разработке](CONTRIBUTING.md)

Исходный код распространяется по лицензии [Apache-2.0](LICENSE). Сторонние компоненты сохраняют собственные [лицензии](docs/third-party.md).
