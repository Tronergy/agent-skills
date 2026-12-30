#!/usr/bin/env node
// Use: node check-transfer.mjs --from SENDER --to RECEIVER --amount 25.50
// Prints JSON. Exit code 0: no problem found. 1: do not send yet. 2: something could not be read.
import { checkTransfer } from './transfer.mjs'

const option = (name) => process.argv[process.argv.indexOf(`--${name}`) + 1]
if (!['from', 'to', 'amount'].every((name) => process.argv.includes(`--${name}`))) {
  console.error('Use: node check-transfer.mjs --from SENDER --to RECEIVER --amount 25.50')
  process.exit(2)
}
const result = await checkTransfer({ from: option('from'), to: option('to'), amount: option('amount') })
console.log(JSON.stringify(result, null, 2))
process.exitCode = result.problems.length > 0 ? 1 : result.unknown.length > 0 ? 2 : 0
