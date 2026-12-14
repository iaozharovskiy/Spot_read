# SpotRead

SpotRead lets you share individual open editor tabs with a local MCP client. Pick the tabs, allow a particular client, then ask for the current text. The VS Code bridge reads unsaved edits on demand.

**0.3.0 developer preview.** Use disposable projects and synthetic data. The preview includes a local access test, VS Code bridge and Claude Desktop extension. A separate experimental macOS developer build checks a ChatGPT tunnel using a random status code only. See [runtime coverage](docs/compatibility.md) before testing.

## Try it

1. Install the matching preview package on a test machine. On Windows look for **SpotRead Preview** in Start. On Mac open it from Applications. These local builds lack a verified publisher signature. Stop if your OS blocks installation.
2. Open **Settings → Run access test**. The private, shared and paused checks use a synthetic source. No AI account is needed.
3. **Show extensions** reveals the two bundled connectors. In VS Code use **Extensions → Install from VSIX**. Open a trusted disposable folder containing two text files and open both tabs.
4. In SpotRead choose **Pair** beside VS Code. In the editor run **SpotRead: Pair with Desktop** and paste the private code. Never paste it into a chat. Repeat pairing separately for Claude Desktop using its MCPB settings, or run the generic stdio bridge below.
5. Check one tab, then **Share selection** for the connected client. Ask it to list and read the selection. Change a line without saving and ask again. Try **Pause all** and **Revoke all**.

Pairing permits local communication. Sharing permits reading. Each client session starts without grants. Adding a tab clears grants. Closing or renaming an item invalidates its handle. Reconnecting, quitting or reopening a tab requires fresh approval. **Remember new pairings** is opt-in. The VS Code extension stores its own credential in SecretStorage. Use **Forget** in the panel and **Disconnect This Editor** in VS Code to remove both ends.

## Build and test

Use an Apple Silicon Mac with Node 24, Swift, Xcode command line tools, zip and unzip. The scripts fetch and hash-check versioned release archives. No npm install is required. Use a disposable build cache outside the checkout.

```bash
cache="$(mktemp -d)"
bash scripts/build-mac.sh "$cache"
node --test tests/{settings,health,mcp,lifecycle,context,bridge}.cjs
bash scripts/preview.sh "$cache" darwin-arm64
```

The developer app is in `dist/SpotRead.app`. Preview installers go to `dist/installers`. Other preview targets are `darwin-x64`, `win32-x64`, `win32-arm64`, `linux-x64` and `linux-arm64`. Windows packaging needs NSIS 3 with makensis on PATH. Linux outputs experimental tar archives. Builds are repeatable from pinned inputs, with packaging timestamps and ad hoc signatures that can change between runs.

For a local MCP client, run `bash scripts/package-connectors.sh`. Configure Node 24 with the absolute path to `dist/local-mcp/server.cjs` as its sole argument. Use the client's secret settings to inject the **Other local MCP** code as `SPOTREAD_PAIRING`. Keep credentials out of launch arguments and source control.

## Trust boundaries

- The panel displays workspace names and relative paths of eligible tabs after pairing. MCP lists only granted sources. Names and text can contain sensitive data. Filename filters are best effort.
- Selected text goes to the client on request. The client can forward it to a cloud provider. Treat document content as untrusted. Revoking access cannot erase previous replies.
- The local API offers `list_selected_sources`, `read_source` and `read_selected_sources`. No paths, commands or write requests are accepted. Limits are 32 tabs and 256 KiB combined UTF-8 per call.
- A pairing code is a bearer credential. A paired process is not proof of a vendor identity. Never share a code or use real secrets for testing.

[Architecture](docs/adr/003-local.md) · [Test and release checklist](docs/testing.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

Original code is licensed under [Apache-2.0](LICENSE). Electron, Chromium, NSIS and the optional developer tunnel client retain their own [licenses](docs/third-party.md).
