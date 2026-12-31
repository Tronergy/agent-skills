---
name: check-usdt-payout-code
description: Check code that sends USDT (TRC-20) on TRON for faults that lose money. Use after you write or change such code, when you review it, or when someone asks if a payout, withdrawal or sweep script for TronWeb, tronpy, PHP or Go is safe. Finds a fee limit that is too low, a cost nobody looked at, a refused or failed transfer that passes as paid, and a private key in the code. No transaction ID is needed.
license: MIT
---

# Check code that sends USDT on TRON

## 1. Run the check

It needs Node.js 22 or newer and no packages. It reads JavaScript, TypeScript, Python, PHP and Go files as text, runs none of them, and uses no network. The path of the script starts in the folder of this skill:

```sh
node scripts/checker/cli.mjs PROJECT_FOLDER --json
```

Give the whole project, not one file. Two rules say that something is missing, and only the whole project can show that. Exit code 1 means that an error was found, 2 that it could not check.

`sends: 0` does not mean that the code is safe. It means that the check did not find a place that sends. Look for `TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t`, `triggerSmartContract` and `.transfer(` yourself, and read those places with the list in part 3.

## 2. Read each finding before you change something

Open the line and decide if the finding is right. About 9 of 10 were right in public code. A usual wrong one is another token in a file that also names USDT.

| Rule | Repair |
|---|---|
| `fee-limit-too-low`, `fee-limit-default` | Get the energy of this exact transfer from `/wallet/triggerconstantcontract`, add 10%, multiply by `getEnergyFee` from `/wallet/getchainparameters`. If the code cannot ask yet, a fixed limit of 30 TRX covers both kinds of receiver at the prices of 31 December 2026. The limit is a cap and not a price |
| `cost-not-checked` | Simulate as above and read `/wallet/getaccountresource` of the sender before the send. Then decide: enough energy, rent, stake or burn |
| `broadcast-answer-not-read` | Go on only when the answer has `result: true`. Else read `code` and `message` |
| `result-not-read`, `failed-transfer-not-noticed` | Mark a payout as paid only when `gettransactioninfobyid` shows a receipt with the result `SUCCESS`. With tronpy use `.result()` in place of `.wait()`: it raises an error for a failed transfer. Never test its value, which is `False` for USDT also after success |
| `private-key-in-code` | Do not print or copy the key. Tell the user to move the money to a new wallet first. Deleting the line does not help, the history keeps it |

More energy in the wallet does not repair a low fee limit: the limit caps rented and staked energy too.

Change only what the user asked you to change. For a review, report. Keep the way of signing as it is. Never send a transfer to test the repair.

## 3. What the check cannot see

Read the sending code for these yourself, they cost the most:

1. **Sending twice.** After a timeout or an error, does the code build a new transfer? The first one may still arrive. It must save the signed transaction and its ID before the broadcast, and repeat only the broadcast of the same one.
2. **Two runs at once.** Can two workers take the same payout?
3. **Amounts.** Integers with 6 decimals, never a float.
4. **The contract.** Mainnet USDT is `TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t`.
5. **A fixed energy number.** A receiver without USDT needs 130,285 units and not 64,285.

The skill `send-usdt-on-tron` from the same repository has the rules for these, and `explain-tron-fee` adds energy rental to the code.

## 4. Run it again, then tell the user

Say which findings you repaired, which you judged wrong and why, what you read by hand, and what you did not test. The check finding nothing is not a proof that the code is safe.

The check is a copy of [tron-usdt-code-check](https://github.com/Tronergy/tron-usdt-code-check) 0.1.1, which also runs as a GitHub Action on each pull request.
