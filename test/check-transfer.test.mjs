import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addressToHex, checkTransfer, parseUnits } from '../skills/send-usdt-on-tron/scripts/transfer.mjs'

const FROM = 'THEoo4gXfWMjuNyn8w8TMV1JvviFQxg45N'
const TO = 'TBkeDcexBphUUSU6y4DnZsY4MpdeKJnTJN'
const FROM_HEX = await addressToHex(FROM)

function network({ sender = 50_000_000n, receiver = 1n, trx = 20_000_000, energy = 0, down = [], simulation = {}, frozen = null } = {}) {
  const asked = []
  const run = async (url, init) => {
    asked.push(url)
    if (down.some((part) => url.includes(part))) return new Response('{}', { status: 503 })
    const body = init?.body ? JSON.parse(init.body) : {}
    const answer = url.includes('rate?energy=') ? { ok: true, priceTrx: '1.450000', quotedAt: 'now' }
      : url.endsWith('getaccount') ? { balance: trx }
      : url.endsWith('getaccountresource') ? { EnergyLimit: energy, freeNetLimit: 600 }
      : url.endsWith('getchainparameters') ? { chainParameter: [{ key: 'getEnergyFee', value: 100 }, { key: 'getTransactionFee', value: 1000 }] }
      : body.function_selector.startsWith('isBlackListed') ? { result: { result: true }, constant_result: [(frozen === body.parameter.slice(-40) ? '1' : '0').padStart(64, '0')] }
      : body.function_selector.startsWith('balanceOf') ? { result: { result: true }, constant_result: [(body.parameter.endsWith(FROM_HEX) ? sender : receiver).toString(16).padStart(64, '0')] }
      : { result: { result: true }, energy_used: receiver > 0n ? 64_285 : 130_285, transaction: { ret: [{}] }, ...simulation }
    return new Response(JSON.stringify(answer))
  }
  return { run, asked }
}
const check = (options, input = {}) => checkTransfer({ from: FROM, to: TO, amount: '25.5', ...input }, network(options).run)

test('a good transfer: cost, fee limit and rental price', async () => {
  const result = await check()
  assert.deepEqual([result.ok, result.burnTrx, result.rent.energy, result.receiverHoldsUsdt], [true, 6.4285, 65_000, true])
  assert.match(result.rent.order, new RegExp(`#from=${FROM}&to=${TO}$`))
})
test('energy on the wallet: nothing to burn and nothing to sell', async () => {
  const result = await check({ energy: 70_000, trx: 0 })
  assert.deepEqual([result.ok, result.burnTrx, result.rent], [true, 0, null])
})
test('stops when USDT or TRX is missing or the simulation fails', async () => {
  assert.equal((await check({ sender: 1n })).ok, false)
  assert.match((await check({ trx: 1_000_000 })).problems[0], /It would fail/)
  assert.match((await check({ simulation: { result: {} } })).problems[0], /Do not send/)
})
test('names no rental for a wallet that cannot use it, or when burning costs no more', async () => {
  const cases = [{ sender: 0n }, { sender: 1n }, { frozen: await addressToHex(TO) }, { frozen: FROM_HEX }, { simulation: { result: {} } }, { down: ['getaccountresource'] }, { energy: 60_000 }]
  for (const state of cases) assert.equal((await check(state)).rent, null, JSON.stringify(state, (key, value) => typeof value === 'bigint' ? String(value) : value))
  assert.equal((await check({ trx: 0 })).rent.energy, 65_000)
  assert.equal((await check({ trx: 0, receiver: 0n })).rent.energy, 131_000)
})
test('says that a missing balance could not be read, and does not sell on a guess', async () => {
  const { run } = network()
  const silent = async (url, init) => init?.body?.includes('balanceOf') ? new Response('{}', { status: 503 }) : run(url, init)
  const result = await checkTransfer({ from: FROM, to: TO, amount: '25.5' }, silent)
  assert.deepEqual([result.ok, result.rent], [false, null])
  assert.match(result.unknown[0], /USDT of the sender/)
})
test('stops when Tether froze one of the addresses: the simulation does not notice a frozen receiver', async () => {
  for (const address of [TO, FROM]) {
    const result = await check({ frozen: await addressToHex(address) })
    assert.equal(result.ok, false)
    assert.match(result.problems[0], /frozen/)
  }
})
test('a node that is down gives unknown, never ok', async () => {
  const result = await check({ down: ['getaccountresource'] })
  assert.deepEqual([result.ok, result.burnTrx, result.problems.length], [false, null, 0])
  assert.equal((await check({ down: ['publicnode'] })).ok, true)
})
test('wrong input never reaches the network', async () => {
  for (const input of [{ to: TO.replace('J', 'K') }, { to: FROM }, { amount: '1,5' }, { amount: '0' }, { to: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' }]) {
    const { run, asked } = network()
    assert.equal((await checkTransfer({ from: FROM, to: TO, amount: '1', ...input }, run)).ok, false)
    assert.equal(asked.length, 0)
  }
  assert.equal(parseUnits('0.000001'), 1n)
  assert.equal(parseUnits('1.0000001'), null)
})
test('the accept skill names the rules that keep a payment on its own invoice', async () => {
  const text = await (await import('node:fs/promises')).readFile(new URL('../skills/accept-usdt-trc20/SKILL.md', import.meta.url), 'utf8')
  for (const rule of [/reserved for some days/, /older than the invoice/, /two decimals/, /never share a database/, /simulated payment never/]) assert.match(text, rule)
})
