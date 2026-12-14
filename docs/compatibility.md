# Compatibility · 2026-12-14

“verified” means the named scenario was observed. “documented_only” describes a vendor capability. “untested” records an open question. “unsupported” applies to the specific route. Neither a CLI nor an API implies consumer chat support.

| Surface | Scope and plan | Status and evidence |
| --- | --- | --- |
| ChatGPT web | One personal Plus account, private custom MCP tunnel | verified for the earlier status-only build. A fresh code arrived, pause blocked access and resume returned another code. The paused request took about four minutes to resolve. No files. [Tunnel guide](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) |
| ChatGPT web | Other tiers and workspaces | documented_only for [custom MCP configuration](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt). Availability depends on plan, feature rollout and admin policy. The Plus observation does not establish general entitlement. |
| ChatGPT desktop | All plans | untested for this private plugin. [Custom server guide](https://developers.openai.com/api/docs/guides/custom-mcp-server) |
| ChatGPT mobile | All plans | untested for the tunnel. No mobile integration shipped. [MCP guide](https://learn.chatgpt.com/docs/extend/mcp) |
| Codex CLI | Developer clients | documented_only for [local MCP](https://developers.openai.com/codex/mcp/). No SpotRead account test. |
| Claude Desktop | Local extension, plan and policy eligibility untested | documented_only. [Local MCP setup](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop). Claude Desktop was unavailable. The MCPB payload was exercised with a harness. |
| Claude web | Local MCPB, all plans | unsupported on this route. Remote [connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) are documented_only for eligible Free and paid accounts with plan limits and organization policy. |
| Claude mobile | Local MCPB, all plans | unsupported on this route. Remote SpotRead use untested. [Connector distinctions](https://support.claude.com/en/articles/11725091-when-to-use-desktop-and-web-connectors) |
| Claude Code CLI | Developer clients | documented_only for [local MCP](https://code.claude.com/docs/en/mcp). No live integration test. |
| Gemini web | Eligible US personal account, English, adult, activity enabled. Tier unverified | documented_only for [custom MCP server URL and OAuth](https://support.google.com/gemini/answer/17209137?hl=en). No SpotRead endpoint configured. |
| Gemini mobile | Same eligibility, after web setup | documented_only for [linked apps](https://support.google.com/gemini/answer/17209137?hl=en). No live test. |
| Gemini desktop | Native app, any tier | untested. Browser availability does not establish native integration. |
| Gemini CLI | Developer clients | documented_only for [MCP](https://geminicli.com/docs/tools/mcp-server/). |
| Other AI clients | Copilot, Grok, Perplexity and local hosts | untested in actual chats. The generic stdio harness is verified only for its synthetic scenario. |

## Desktop

- **macOS arm64** · verified for build, ad hoc signature checks, a local proxy test in the developer window, the Preview app launched from extracted payload and its isolated access check. The installer workflow, login item and independent-machine Gatekeeper behavior remain untested.
- **macOS Intel and Windows x64/ARM64** · cross-packaged previews, runtime untested. Installer extraction is a packaging check.
- **Linux** · experimental portable builds and CI configuration. Runtime untested. No automatic startup or tray dependency.
- **VS Code** · packaged VSIX bridge tested against a simulated host. Real installation and pairing remain untested. [Workspace trust](https://code.visualstudio.com/api/extension-guides/workspace-trust) is required. Other IDEs are unsupported in this preview.
