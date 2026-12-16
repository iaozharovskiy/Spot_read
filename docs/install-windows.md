# Установка и использование SpotRead на Windows

**SpotRead** — локальный менеджер контекста для IDE. Вы отмечаете нужные открытые вкладки VS Code, а подключённые ИИ (**Gemini**, **Perplexity**, **Claude**) читают их актуальное содержимое (включая несохранённые правки) строго в режиме чтения и только пока вы не нажали **Pause** или **Revoke**.

## 1. Скачайте установщик

Откройте **Параметры → Система → О системе** и посмотрите «Тип системы» (`x64` или `ARM64`):

| Архитектура Windows | Установщик (0.4.0 Preview) |
| --- | --- |
| Windows 10/11 (x64 — большинство ПК) | [SpotRead-0.4.0-Windows-x64.exe](https://github.com/iaozharovskiy/Spot_read/releases/download/v0.4.0/SpotRead-0.4.0-Windows-x64.exe) |
| Windows 11 (ARM64) | [SpotRead-0.4.0-Windows-arm64.exe](https://github.com/iaozharovskiy/Spot_read/releases/download/v0.4.0/SpotRead-0.4.0-Windows-arm64.exe) |

[Страница релиза v0.4.0](https://github.com/iaozharovskiy/Spot_read/releases/tag/v0.4.0) · [Контрольные суммы SHA-256](https://github.com/iaozharovskiy/Spot_read/releases/download/v0.4.0/SHA256SUMS.txt)

> Установщики preview пока не подписаны сертификатом Authenticode. Windows SmartScreen может показать предупреждение о неизвестном издателе — не отключайте Защитник Windows без понимания рисков. Для проверки используйте тестовую папку без личных секретов.

## 2. Установите и проверьте работу

1. Запустите `.exe` — права администратора не требуются (установка идёт в `%LOCALAPPDATA%\Programs\SpotRead Preview`).
2. Откройте **SpotRead Preview** из меню **Пуск** (значок также появится в системном трее).
3. Откройте **Settings → Run access test** и дождитесь статуса **Passed** — тест проверяет приватный режим, чтение и паузу на синтетическом документе без аккаунтов ИИ.
4. Закрытие окна сворачивает SpotRead в трей; для полного выхода нажмите правой кнопкой по значку в трее → **Quit SpotRead**.

## 3. Подключите VS Code

1. В SpotRead нажмите **Settings → Show extensions** — в Проводнике откроется папка с `SpotRead-VSCode.vsix` и `SpotRead-Claude.mcpb`.
2. В VS Code: **Extensions → … → Install from VSIX…** → выберите `SpotRead-VSCode.vsix`.
3. В SpotRead: **Back to tabs → Pair** напротив **VS Code** → скопируйте код.
4. В VS Code: `Ctrl+Shift+P` → **SpotRead: Pair with Desktop** → вставьте код.

## 4. Подключите ИИ-клиент

- **Gemini CLI:** в карточке **Gemini** нажмите **Auto-Configure**. SpotRead создаст бэкап `.bak` и обновит `%USERPROFILE%\.gemini\settings.json` с запуском через встроенный Electron (`ELECTRON_RUN_AS_NODE=1`, отдельный Node.js в `PATH` не нужен). Перезапустите Gemini CLI.
- **Perplexity Desktop:** в карточке **Perplexity** нажмите **Auto-Configure** (обновит `%APPDATA%\Perplexity\mcp_config.json`; если приложение не обнаружено — используйте **Create default config** или **Copy JSON**). Перезапустите Perplexity.
- **Gemini Web / Perplexity Web:** включите тумблер **Web Access** (локальный Streamable HTTP `127.0.0.1` с capability-токеном; при наличии `cloudflared` можно включить **Quick Tunnel**) и скопируйте ссылку кнопкой **Copy … Web URL**.
- **Claude Desktop:** установите `SpotRead-Claude.mcpb`, нажмите **Pair** напротив **Claude Desktop** и вставьте код в настройки расширения.

> Коды спаривания и Web-ссылки с токеном держите в секрете и не отправляйте в чат.

## 5. Передача файлов в ИИ

1. Отметьте нужные вкладки в **Open tabs** (прогресс-бар покажет объём относительно лимита 256 КБ).
2. Нажмите **Allow reading** / **Share selection** напротив нужного клиента.
3. Попросите ИИ прочитать выбранные вкладки. Несохранённые правки из VS Code сразу подхватятся при следующем запросе.
4. Нажмите **Pause all** или **Revoke all**, чтобы мгновенно закрыть доступ.

## Удаление

Отключите **Settings → Open at login**, нажмите **Forget** для подключений, выполните **SpotRead: Disconnect This Editor** в VS Code, закройте приложение через **Quit SpotRead** и удалите **SpotRead Preview** через **Параметры → Приложения → Установленные приложения** (или запустите `Uninstall.exe` в папке установки).

[Вернуться к README](../README.md)
