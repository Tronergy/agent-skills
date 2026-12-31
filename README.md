# USDT on TRON: a plugin for coding agents

Ask your coding agent: **"Why did this USDT transfer burn 13 TRX?"** and give it the transaction ID. It reads the receipt from the chain, tells you the reason, and can add cheaper sending to your code.

По-русски: плагин объясняет, почему перевод USDT (TRC-20) сжёг 13 TRX, и помогает снизить комиссию в вашем коде.
中文：解释一笔 USDT（TRC-20）转账为什么烧掉 13 TRX，并帮助你在代码中降低手续费。

| Skill | What your agent can do with it |
|---|---|
| [explain-tron-fee](skills/explain-tron-fee/SKILL.md) | Say why a transfer burned TRX or failed with `OUT_OF_ENERGY`, and add energy rental to a payout script |
| [check-usdt-payout-code](skills/check-usdt-payout-code/SKILL.md) | Check code that sends USDT for faults that lose money: low fee limit, a failed transfer that passes as paid, a key in the code |
| [send-usdt-on-tron](skills/send-usdt-on-tron/SKILL.md) | Check a transfer before you sign it, find out if it arrived and if it is safe to send again |
| [accept-usdt-trc20](skills/accept-usdt-trc20/SKILL.md) | Add USDT payments to an app, without a payment company and without a private key on the server |

It also connects a [read-only MCP server](https://docs.tronergy.io/docs/guides/mcp) with live prices. No account, no API key.

## Install

| Agent | Command |
|---|---|
| Claude Code | `claude plugin marketplace add Tronergy/agent-skills`<br>`claude plugin install usdt-on-tron@tronergy-agent-skills` |
| Codex | `codex plugin marketplace add Tronergy/agent-skills`<br>`codex plugin add usdt-on-tron@tronergy-agent-skills` |
| GitHub Copilot CLI | `copilot plugin marketplace add Tronergy/agent-skills`<br>`copilot plugin install usdt-on-tron@tronergy-agent-skills` |
| Gemini CLI | `gemini extensions install https://github.com/Tronergy/agent-skills` |
| OpenCode 2 | `opencode plugin add github:Tronergy/agent-skills` |
| Cline, Cursor, Windsurf, Zed, Replit and others | `npx skills add Tronergy/agent-skills` |

The last command installs the skills without the MCP server. Cline can add the server with `cline mcp add tronergy https://docs.tronergy.io/mcp/read-only --transport http --yes`. In other agents, add that address as a remote MCP server (streamable HTTP).

In VS Code run **Chat: Install Plugin from Source** and give the address of this repository. The root `plugin.json` follows the open [Agent Plugins](https://agent-plugins.org) format.

## Or without an agent

```sh
node skills/explain-tron-fee/scripts/explain-fee.mjs 226ec2d5805c12d2b8f75f9dcb5a43b11729fc15dcfc628b0a3c8375ba702290
```

A part of the answer:

```json
"burnedTrx": { "total": 13.0285, "energy": 13.0285, "bandwidth": 0, "other": 0 },
"receiverHeldUsdt": false,
"why": [
  "The receiver held no USDT. The contract had to create a new entry for it, and that needs about twice the energy.",
  "The wallet had no energy, so the network burned TRX for all 130285 units."
]
```

## What it never does

It never asks for a private key or seed phrase, and never sends, orders or pays on its own. The scripts read public TRON nodes and one public price. They need no installation. Read them before you run them. The code check uses no network. Its parser in `skills/check-usdt-payout-code/scripts/checker/vendor` is an unchanged copy of [@vscode/tree-sitter-wasm](https://github.com/microsoft/vscode-tree-sitter-wasm) 0.3.1 (MIT).

## What was tested

On macOS on 31 December 2026, from a local copy and with an empty home folder:

- Version 0.3.0: Claude Code 2.1.358, Codex 0.180.0, Gemini CLI 0.74.1, Copilot CLI 1.0.129 and `npx skills` installed it. Claude Code and Copilot CLI reported four skills. The code check ran from the copy that Claude Code, Codex, Gemini CLI and `npx skills` made.
- Codex did one whole review: asked if a small payout script is safe, it chose the code check by itself, found the faults and repaired the script. The script was not run and nothing was sent.
- Version 0.2.0: OpenCode 2.6.7 listed the skills and the MCP server. With 0.3.0 only the unit test of its plugin file ran. Claude Code explained a real 13 TRX transfer and changed a small payout script, twice. No order was placed and no USDT was sent.
- `npx skills` puts the skills into the shared folder `.agents/skills`, which Cline, Cursor, Windsurf, Zed and Replit read according to that tool or their documentation.

The apps of VS Code, Cursor, Windsurf, Zed and Replit were not opened for this test.

`node --test` runs the tests without the network, with five real receipts from the chain.

## Who wrote this

Tronergy, a seller of TRON energy. The scripts show our live price and a link to our shop. The link of the transfer check holds the two TRON addresses of the transfer. Other sellers have other prices, and the skills work with any of them.

MIT licence.
