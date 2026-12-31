import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { explainTx, hexToAddress, readTxid } from '../skills/explain-tron-fee/scripts/explain-fee.mjs'

const receipts = JSON.parse(readFileSync(new URL('./fixtures/receipts.json', import.meta.url)))

function network(name, { change = (receipt) => receipt, down = [], price = { ok: true, priceTrx: '2.902000', quotedAt: 'now' } } = {}) {
  const { transaction, info } = change(structuredClone(receipts[name] ?? { transaction: {}, info: {} }))
  return async (url) => {
    if (down.some((part) => url.includes(part))) return new Response('{}', { status: 503 })
    return Response.json(url.includes('rate?energy=') ? price
      : url.endsWith('gettransactionbyid') ? transaction
      : url.endsWith('gettransactioninfobyid') ? info
      : { chainParameter: [{ key: 'getEnergyFee', value: 100 }] })
  }
}
const run = (name, options) => explainTx(receipts[name]?.txid ?? 'a'.repeat(64), network(name, options))

test('13 TRX: the receiver held no USDT and the wallet had no energy', async () => {
  const answer = await run('noUsdt')
  assert.deepEqual([answer.status, answer.burnedTrx.total, answer.receiverHeldUsdt, answer.energy.burned], ['EXPLAINED', 13.0285, false, 130_285])
  assert.equal(answer.to, 'TLpBvraGctzJXTNGRocFonmCahefzDaTqq')
  assert.equal(answer.usdt, '523.430000')
  assert.deepEqual([answer.sameTransferToday.burnTrx, answer.sameTransferToday.rent.energy, answer.sameTransferToday.rent.trx], [13.0285, 131_000, 2.902])
})

test('a transfer with energy burned nothing', async () => {
  const answer = await run('energyCovered')
  assert.deepEqual([answer.burnedTrx.total, answer.receiverHeldUsdt, answer.sameTransferToday.rent.energy], [0, true, 65_000])
})

test('a failed transfer gives no saving and no reason about the receiver', async () => {
  const answer = await run('outOfEnergy')
  assert.deepEqual([answer.result, answer.receiverHeldUsdt, answer.sameTransferToday], ['OUT_OF_ENERGY', null, null])
  assert.match(answer.why[0], /too little TRX or energy/)
  assert.match(answer.next, /still holds the USDT.*not sent again later.*Only then/)
  const limited = await run('outOfEnergy', { change: (receipt) => { receipt.transaction.raw_data.fee_limit = 3_360_600; return receipt } })
  assert.match(limited.why[0], /fee_limit was too low/)
})

test('a transfer by another wallet names the payer and guesses nothing', async () => {
  const answer = await run('transferFrom')
  assert.equal(answer.method, 'transferFrom')
  assert.notEqual(answer.payer, answer.from)
  assert.deepEqual([answer.receiverHeldUsdt, answer.sameTransferToday.rent], [null, null])
})

test('other contracts and fake USDT are not explained', async () => {
  assert.equal((await run('otherCall')).status, 'NOT_A_USDT_TRANSFER')
  const fake = await run('noUsdt', { change: (receipt) => { receipt.transaction.raw_data.contract[0].parameter.value.contract_address = `41${'0'.repeat(40)}`; return receipt } })
  assert.equal(fake.status, 'NOT_A_USDT_TRANSFER')
})

test('a memo fee is shown on its own', async () => {
  const answer = await run('noUsdt', { change: (receipt) => { receipt.info.fee += 1_000_000; return receipt } })
  assert.equal(answer.burnedTrx.other, 1)
  assert.match(answer.why.at(-1), /memo/)
})

test('unknown is never called failed', async () => {
  assert.equal((await run('missing')).status, 'NOT_FOUND')
  assert.equal((await run('noUsdt', { down: ['/wallet/'] })).status, 'UNREADABLE')
  const second = await run('noUsdt', { down: ['publicnode'] })
  assert.deepEqual([second.status, second.errors.length], ['EXPLAINED', 1])
  const noPrice = await run('noUsdt', { down: ['rate?energy='] })
  assert.deepEqual([noPrice.status, noPrice.sameTransferToday.rent], ['EXPLAINED', null])
})

test('input: a hash, a link, and nothing else', async () => {
  const id = receipts.noUsdt.txid
  assert.equal(readTxid(`https://tronscan.org/#/transaction/${id.toUpperCase()}`), id)
  assert.equal(readTxid(`${id}0`), null)
  assert.equal((await explainTx('abc', () => assert.fail('no request'))).status, 'WRONG_INPUT')
  assert.equal(hexToAddress('41a614f803b6fd780986a42c78ec9c7f77e6ded13c'), 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t')
})
