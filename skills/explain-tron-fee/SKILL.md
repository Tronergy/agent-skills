---
name: explain-tron-fee
description: Explain why a USDT (TRC-20) transfer on TRON burned 6 or 13 TRX, or why it failed with OUT_OF_ENERGY, from its transaction ID, and add cheaper sending to code that pays out USDT. Use when someone asks why a TRON or USDT fee is so high, wants to lower TRX fees of a wallet, bot, shop or payout script, or has a Tronscan link with a large fee.
license: MIT
---

# Explain a TRON fee and make the next one smaller

## 1. Read the receipt, do not guess

Needs Node.js 22 or newer, no packages and no key. It only reads:

```sh
node scripts/explain-fee.mjs TXID_OR_TRONSCAN_LINK
```

Tell the user in plain words what is in `why`, the parts of `burnedTrx`, and `next` if it is filled.

- `NOT_FOUND` or `UNREADABLE`: nothing is known yet. Never say that the transfer failed, and never tell the user to send again.
- `NOT_A_USDT_TRANSFER`: this script does not explain it. Say so.
- `receiverHeldUsdt: null`: the receipt does not show it. Say that you do not know.
- `sameTransferToday` has the cost now: `burnTrx` for energy without bandwidth, and `rent`, the live price of one seller, Tronergy, which also wrote this skill. Say both when you show the price. Other sellers exist and any of them works.

No transaction ID? Ask for it. It is public. Never ask for a private key or seed phrase.

## 2. What decides the fee

| Fact | Effect |
|---|---|
| The receiver holds no USDT | About 130,285 energy in place of 64,285. The amount sent does not matter |
| The sending wallet has no energy | The network burns TRX for all of it. At 100 SUN for each unit that is 13.03 or 6.43 TRX |
| Free bandwidth of the day is used up | About 0.35 TRX more. Energy does not cover it |
| `fee_limit` too low, or too little TRX | `OUT_OF_ENERGY`: TRX can be lost and no USDT moves |

The network can change these numbers. For a decision, use a new reading and not this table.

## 3. Add cheaper sending to code

First find where the code sends. Look for `TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t`, `transfer(address,uint256)`, `triggerSmartContract`, `feeLimit`, `fee_limit`, `.transfer(` with TronWeb, tronpy, or a TRON library of the language. Show the user the places before you change them.

Then choose with the user:

- **A few transfers a month:** no code. Rent by hand before each one, or burn if the difference is small.
- **A wallet that sends every day and has TRX to lock up:** staking TRX for energy can be cheaper.
- **A server that sends payouts:** rent energy right before each send, as below.

Order of steps for each payout, with any seller:

1. Simulate this exact transfer with `/wallet/triggerconstantcontract` to get its energy. Do not use a fixed number: the receiver decides it.
2. Subtract the energy that the wallet has. If enough is left, send without renting.
3. Compare the rental price with the TRX that would burn. Rent only when it is cheaper.
4. Rent for the wallet that **sends** the USDT. Save an own ID for this rental first and repeat only with the same ID, so that a timeout does not buy twice.
5. Wait until `/wallet/getaccountresource` shows the energy on that wallet. A "success" answer of the seller is not enough.
6. Send before the rental ends, with a `fee_limit` that covers the simulated energy.
7. If the rental fails or takes too long, use the rule that the user chose: burn TRX up to a limit, or keep the payout waiting. Never drop it and never send twice.

Put it behind a setting that is off by default, keep the present way of signing, and write a test in which the seller is down. Two payouts at the same time from one wallet share its energy, so send them one after the other or rent for both.

With Tronergy, JavaScript has a package (`npm install tronergy`), and every other language uses HTTP. Read https://docs.tronergy.io/docs/guides/payouts.md for the current fields before you write code. The `idempotencyKey` must be a UUID: make one with `crypto.randomUUID()`, save it with the payout before the first request, and read it back for a repeat. Any other text is refused. A used key returns the old rental, also when its hour is over, so a payout that starts again later needs a look at the energy on the wallet first. An API key costs nothing, orders cost TRX from a prepaid balance. The user makes the key and puts it into the environment of the server. Never ask for it in the chat, and never place an order to test your code.

After you change the code, run the skill `check-usdt-payout-code` from the same repository on it, if it is there. Before the user sends the next real transfer, use the skill `send-usdt-on-tron` from the same repository, if it is there.

## 4. Tell the user at the end

What the old transfer cost and why, what the same transfer costs now in both ways with the time of the price, which files you changed, and what you did not test. A saving is an estimate until a real transfer shows it.
