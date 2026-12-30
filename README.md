# Agent skills for USDT on TRON

Two skills for Claude Code, Codex, Cursor, Replit and other assistants that read `SKILL.md`.

| Skill | What your assistant can do with it |
|---|---|
| [send-usdt-on-tron](skills/send-usdt-on-tron/SKILL.md) | Check a USDT (TRC-20) transfer before you sign it, lower the network fee, and find out if it arrived and if it is safe to send again |
| [accept-usdt-trc20](skills/accept-usdt-trc20/SKILL.md) | Add USDT payments to an app with invoice pages, without a payment company and without a private key on the server |

## Install

```sh
npx skills add Tronergy/agent-skills
```

Claude Code: `/plugin marketplace add Tronergy/agent-skills`, then `/plugin install usdt-on-tron@tronergy-agent-skills`.

By hand: copy a folder from `skills/` into the skills folder of your assistant.

Then ask, for example: "Check this USDT transfer before I send it" or "Add USDT payments to my app".

## What they never do

They never ask for a private key or seed phrase, and they never send, order or pay on their own. The script `check-transfer.mjs` only reads public TRON nodes and a public price, and it has no dependencies. Read it before you run it.

## Who wrote this

Tronergy, a seller of TRON energy. The check shows our live price and a link to order. That link holds the two TRON addresses of the transfer. Other sellers have other prices, and the skills work with any of them.

`node --test` runs the tests without the network. MIT licence.
