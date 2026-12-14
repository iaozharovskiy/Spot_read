# 003 · Separate local access from the remote probe

Accepted for the 0.3 preview on 2026-12-14.

Keep the working Electron shell and Node core. Swift is confined to the macOS marker helper and build-time icon generation. TypeScript transport code is stripped at build time. The desktop process owns permissions. Sandboxed renderers use a small preload API. Closing a tray window releases its renderer. Linux exits on close.

The VS Code extension enumerates trusted local workspace text tabs. The broker derives an opaque per-run device ID and separate adapter instance, tab and client session IDs. Metadata includes platform, origin, capabilities, dirty status and revision. Reads return a fresh editor buffer and timestamp. Identical names in other windows cannot authorize a read. No text cache is maintained. Version checks invalidate in-flight results after a policy change. Context metadata stays in memory.

Two local clients share one selection under separate credentials. A role is a channel label, not a verified executable identity. Sessions authenticate using a fresh challenge and AES-GCM frames with direction and sequence as authenticated data. Unix sockets use a private user directory, Windows uses named pipes. This protocol needs independent review before production. Compromise of the user account, editor, pairing secret or approved client can compromise content.

The developer-only remote endpoint is a separate process with a single marker tool. There is no authenticated mapping between a remote user and these local grants. Keep the document broker off that route pending identity, device binding, expiry and revocation tests.

Evaluate a smaller native shell or Tauri against measured memory, IPC and packaging costs before migrating. Retain the source schema and authorization model. A future remote consumer and an OS-mediated mobile document provider are distinct features. Neither is enabled here.
