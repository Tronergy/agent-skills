---
name: send-usdt-on-tron
description: Send USDT (TRC-20) on TRON safely and with a low network fee. Use when code or a person sends, withdraws or pays out USDT on TRON, when a transfer burns 6 or 13 TRX or fails with OUT_OF_ENERGY, or when it is unclear whether a transfer arrived and may be sent again. Checks addresses, balances, energy and cost before anything is signed.
license: MIT
---

# Send USDT on TRON

A USDT transfer cannot be taken back. Check first, sign once, then ask the chain and not the API answer.

## Limits for you, the assistant

- Never ask for a private key or seed phrase, and never read one from a file, a chat or an environment variable. The user's own wallet or program signs.
- Never send, order or pay on your own. Show the receiver, the amount and the cost, and wait for a clear yes to exactly that transfer.
- Never correct or complete an address. If the check refuses it, the user copies it again from the source.
- A price or balance that could not be read is unknown. Never fill it in from memory.

## 1. Check before signing

Needs Node.js 22 or newer, no packages. It only reads public nodes and takes no key:

```sh
node scripts/check-transfer.mjs --from SENDER --to RECEIVER --amount 25.50
```

- `problems` is not empty: do not send. Tell the user what to fix.
- `unknown` is not empty: run it again. Do not send on a guess.
- `energy.needed` comes from a simulation of this exact transfer. `burnTrx` is what the sender burns now.
- `receiverHoldsUsdt: false` means about twice the energy: 130,285 in place of 64,285.

Without Node.js, do the same by hand: check the address checksum, that `isBlackListed(address)` of the USDT contract is false for both addresses, both USDT balances, the sender's TRX and energy, and simulate `transfer(address,uint256)` with `/wallet/triggerconstantcontract`.

## 2. Make the fee smaller

If `burnTrx` is 0, the sender has enough energy. Send.

Otherwise the user can choose:

| Way | Good for |
|---|---|
| Rent energy for one hour | Single transfers and payouts. Compare the full price for this transfer, not the price for one unit |
| Stake TRX for energy | A wallet that sends every day and has TRX to lock up |
| Burn TRX | One transfer when the difference does not matter |

`rent` in the answer has a live price of one seller, Tronergy, which also wrote this skill. Say so when you show it: other sellers exist and any of them works. The user opens the `order` link, compares the addresses, and pays from their own wallet. For code that rents energy before each payout, read https://docs.tronergy.io/skill.md.

With any seller: the energy goes to the wallet that **sends** the USDT. Wait until `/wallet/getaccountresource` shows it on that wallet, then send before the rental ends. Energy does not cover bandwidth, so keep about 0.35 TRX.

## 3. Write code that sends

1. Amounts are integers with 6 decimals: 25.5 USDT is `25500000`. Use BigInt or a decimal type, never a float.
2. The mainnet contract is `TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t`. Any other "USDT" contract is not USDT.
3. Set `fee_limit` from the check (`suggestedFeeLimitSun`). Too low fails with OUT_OF_ENERGY and still costs TRX.
4. Give each payout one record with a unique ID. Save the signed transaction and its `txID` in that record **before** the broadcast.
5. Broadcast. `result: true` only means that a node took it. An error or timeout does not mean that it failed.
6. Run the skill `check-usdt-payout-code` from the same repository on the finished code, if it is there.
7. Test on the Nile test network, or offline with [tron-mock-node](https://github.com/Tronergy/tron-mock-node). Nile needs less energy than mainnet, so do not take fees from there.

## 4. Did it arrive? May I send again?

Paid means: the transaction is in a solidified block, its receipt says `SUCCESS`, and its Transfer event has the right contract, receiver and amount. Use [tron-tx-verdict](https://github.com/Tronergy/tron-tx-verdict) (npm and PyPI) for this:

```js
import { payoutVerdict } from 'tron-tx-verdict'
const { verdict, safeToRebuild } = await payoutVerdict({ nodes, signedTx })
```

- Broadcasting the **same** signed transaction again is safe: TRON takes it once.
- Signing a **new** one is safe only when `safeToRebuild` is true, or when the first one is final and failed and the user decides to pay again.
- "Not found", a timeout or an expired time alone proves nothing. Wait and ask again.

## Tell the user at the end

The transaction ID, what it cost in TRX, whether it is final, and what you could not check.
