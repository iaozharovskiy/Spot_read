# Preview test checklist

Use a fresh OS user or VM, no production keys and a synthetic workspace. Record OS, CPU, build hash, result and a redacted error for each step. A blocked installer is a result. Never disable platform security checks.

1. Verify the SHA-256 digest and architecture. Install the matching package, open the app and confirm Private. Run Settings → Run access test twice. Check for Passed. No sign-in.
2. Open Settings → Show extensions. Install the VSIX in a clean VS Code profile. Create two text tabs in a disposable trusted project. Pair. Inspect names and the initial empty selection.
3. Pair a local MCP client separately. Check one tab. Verify a read fails before Share selection. Share it. Ask for the list and text. Edit without saving. Check that the second read changes. Verify the other tab remains inaccessible.
4. Repeat with a second client. Revoke one, then pause mid-read. Resume access and require a new grant. Try duplicate names in different windows and close/reopen the selected tab. No replacement should inherit a grant.
5. Check sleep, quit/relaunch, closing the window and reconnect. Pairing persistence is opt-in. Repeat with the system vault unavailable. Check login only with explicit consent. Remove login preferences before uninstalling.
6. Quit from the tray, uninstall, check shortcuts and remove the test extension and client configuration. Local preferences may remain. Forget pairings before removal.

## Developer diagnostics

Run `node scripts/idle.cjs` after the Apple Silicon developer build. It measures the Node transport driver over a 30-second idle window after a successful local probe. It excludes Electron. Use `bash scripts/qa-mac.sh "$(mktemp -d)"` for an isolated copy with synthetic credentials. Keep the window open at least five seconds, close it and inspect smoke.json. Working sets include shared pages. They are not unique physical memory.

## Before public release

- Rebuild from a clean Git archive. Verify package contents, signatures and checksums. Scan history and release inputs. Review dependencies, installer permissions and notices.
- Complete both real client and real editor runs. Cover Windows and macOS install, update and removal, vault behavior, long idle and sleep. Report Linux separately.
- Review pairing and IPC independently. Require authenticated user-to-device grants before enabling remote text. Obtain code-signing certificates and notarize the Mac build.
- Confirm release authorization separately. CI builds and tests without publishing.
