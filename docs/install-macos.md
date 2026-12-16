# Установка и использование SpotRead на macOS

**SpotRead** — локальный менеджер контекста для IDE. Вы отмечаете нужные открытые вкладки VS Code, а подключённые ИИ (**Gemini**, **Perplexity**, **Claude**) читают их актуальное содержимое (включая несохранённые правки) строго в режиме чтения и только пока вы не нажали **Pause** или **Revoke**.

## 1. Скачайте установщик

Откройте **Apple → Об этом Mac** и выберите пакет под ваш процессор:

| Процессор | Файл для скачивания (0.4.0 Preview) |
| --- | --- |
| Apple Silicon (M1–M4) | [SpotRead-0.4.0-macOS-arm64.pkg](https://github.com/iaozharovskiy/Spot_read/releases/download/v0.4.0/SpotRead-0.4.0-macOS-arm64.pkg) |
| Intel | [SpotRead-0.4.0-macOS-x64.pkg](https://github.com/iaozharovskiy/Spot_read/releases/download/v0.4.0/SpotRead-0.4.0-macOS-x64.pkg) |

[Страница релиза v0.4.0](https://github.com/iaozharovskiy/Spot_read/releases/tag/v0.4.0) · [Контрольные суммы SHA-256](https://github.com/iaozharovskiy/Spot_read/releases/download/v0.4.0/SHA256SUMS.txt)

> Пакеты preview не подписаны Developer ID и не нотариализованы Apple. Не отключайте системную защиту macOS; при блокировке сообщите автору версию macOS и текст предупреждения.

## 2. Установите и проверьте работу

1. Откройте `.pkg`, пройдите установщик и запустите **SpotRead Preview** из «Программ» (значок появится в строке меню).
2. Откройте **Settings → Run access test** и дождитесь статуса **Passed** — тест проверяет приватный режим, чтение и паузу на синтетическом документе без аккаунтов ИИ.
3. Закрытие окна оставляет SpotRead работать в строке меню; для полного выхода выберите **Quit SpotRead**.

## 3. Подключите VS Code

Используйте доверенную рабочую папку (для первых тестов — без личных секретов):

1. В SpotRead нажмите **Settings → Show extensions** — откроется папка с `SpotRead-VSCode.vsix` и `SpotRead-Claude.mcpb`.
2. В VS Code: **Extensions → … → Install from VSIX…** → выберите `SpotRead-VSCode.vsix`.
3. В SpotRead: **Back to tabs → Pair** напротив **VS Code** → скопируйте код.
4. В VS Code: `⌘⇧P` → **SpotRead: Pair with Desktop** → вставьте код.

## 4. Подключите ИИ-клиент

- **Gemini CLI:** в карточке **Gemini** нажмите **Auto-Configure**. SpotRead создаст бэкап `.bak` и добавит сервер `spotread` в `~/.gemini/settings.json` с запуском через встроенный Electron (`ELECTRON_RUN_AS_NODE=1`, отдельный `node` не требуется). Перезапустите Gemini CLI.
- **Perplexity Desktop:** в карточке **Perplexity** нажмите **Auto-Configure** (если приложение не найдено — выберите **Create default config** или **Copy JSON**). Перезапустите Perplexity.
- **Gemini Web / Perplexity Web:** включите тумблер **Web Access** (локальный Streamable HTTP с capability-токеном; при наличии `cloudflared` можно включить **Quick Tunnel**) и скопируйте ссылку кнопкой **Copy … Web URL**.
- **Claude Desktop:** установите `SpotRead-Claude.mcpb`, нажмите **Pair** напротив **Claude Desktop** в SpotRead и вставьте код в настройки расширения.

> Коды спаривания и Web-ссылки с токеном держите в секрете и не вставляйте в чат.

## 5. Передача файлов в ИИ

1. Отметьте нужные вкладки в **Open tabs** (прогресс-бар покажет объём относительно лимита 256 КБ).
2. Нажмите **Allow reading** / **Share selection** в карточке нужного клиента.
3. Попросите ИИ прочитать выбранные вкладки. Изменения в редакторе без сохранения сразу доступны при следующем запросе.
4. Нажмите **Pause all** (мгновенно блокирует чтение без зависания веб-чатов) или **Revoke all**, чтобы закрыть доступ.

При добавлении новой вкладки, закрытии файла или переподключении клиента доступ нужно разрешить заново.

## Удаление

Отключите **Settings → Open at login**, нажмите **Forget** для подключений, в VS Code выполните **SpotRead: Disconnect This Editor**, удалите расширения, выберите **Quit SpotRead** и перенесите **SpotRead Preview** в Корзину.

[Вернуться к README](../README.md)
