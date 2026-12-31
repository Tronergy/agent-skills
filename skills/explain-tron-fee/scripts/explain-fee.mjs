#!/usr/bin/env node
// Use: node explain-fee.mjs TXID_OR_TRONSCAN_LINK
// Read-only: asks public TRON nodes for one receipt and one seller for its live price. No key, no dependencies.
// Exit code 0: explained. 1: not a USDT transfer, or wrong input. 2: something could not be read.
import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const NODES = ['https://tron-rpc.publicnode.com', 'https://api.trongrid.io']
const RATE = 'https://apiv2.tronergy.io/api/relayer_tron/public/rate?energy='
const USDT = '41a614f803b6fd780986a42c78ec9c7f77e6ded13c'
const LETTERS = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
// Energy of transfer() in the USDT contract without the extra charge for busy contracts.
const RECEIVER_HELD_USDT = 14_650
const RECEIVER_HELD_NONE = 29_650

const sha256 = (bytes) => createHash('sha256').update(bytes).digest()
const trx = (sun) => sun / 1e6

export function hexToAddress(hex) {
  const body = Buffer.from(hex, 'hex')
  let number = BigInt(`0x${Buffer.concat([body, sha256(sha256(body)).subarray(0, 4)]).toString('hex')}`)
  let text = ''
  for (; number > 0n; number /= 58n) text = LETTERS[Number(number % 58n)] + text
  return text
}

export const readTxid = (text) => /(?:^|[^0-9a-f])([0-9a-f]{64})(?:$|[^0-9a-f])/i.exec(text ?? '')?.[1].toLowerCase() ?? null

function readTransfer({ owner_address: owner, contract_address: contract, data = '' }) {
  if (contract !== USDT) return null
  const word = (index) => data.slice(8 + index * 64, 72 + index * 64)
  const address = (index) => hexToAddress(`41${word(index).slice(24)}`)
  const usdt = (index) => {
    const units = BigInt(`0x${word(index)}`)
    return `${units / 1_000_000n}.${(units % 1_000_000n).toString().padStart(6, '0')}`
  }
  if (/^a9059cbb[0-9a-f]{128}$/i.test(data)) return { method: 'transfer', payer: hexToAddress(owner), from: hexToAddress(owner), to: address(0), usdt: usdt(1) }
  if (/^23b872dd[0-9a-f]{192}$/i.test(data)) return { method: 'transferFrom', payer: hexToAddress(owner), from: address(0), to: address(1), usdt: usdt(2) }
  return null
}

export function explain(transaction, info, energyPriceNow) {
  const contract = transaction.raw_data.contract[0]
  const transfer = contract.type === 'TriggerSmartContract' ? readTransfer(contract.parameter.value) : null
  if (!transfer) return null

  const { receipt } = info
  const result = receipt.result ?? transaction.ret?.[0]?.contractRet ?? 'UNKNOWN'
  const total = receipt.energy_usage_total ?? 0
  const penalty = receipt.energy_penalty_total ?? 0
  const covered = (receipt.energy_usage ?? 0) + (receipt.origin_energy_usage ?? 0)
  const burnedEnergy = Math.max(0, total - covered)
  const priceThen = burnedEnergy > 0 && receipt.energy_fee ? receipt.energy_fee / burnedEnergy : energyPriceNow
  const otherSun = (info.fee ?? 0) - (receipt.energy_fee ?? 0) - (receipt.net_fee ?? 0)
  const base = total - penalty
  const receiverHeldUsdt = result !== 'SUCCESS' || transfer.method !== 'transfer' ? null
    : base === RECEIVER_HELD_USDT ? true : base === RECEIVER_HELD_NONE ? false : null

  const why = []
  let next = null
  if (result === 'SUCCESS') {
    if (receiverHeldUsdt === false) why.push('The receiver held no USDT. The contract had to create a new entry for it, and that needs about twice the energy.')
    if (receiverHeldUsdt === true) why.push('The receiver already held USDT, so this was the cheaper of the two cases.')
    if (burnedEnergy > 0 && covered === 0) why.push(`The wallet had no energy, so the network burned TRX for all ${total} units.`)
    if (burnedEnergy > 0 && covered > 0) why.push(`Energy covered ${covered} of ${total} units. The network burned TRX for the other ${burnedEnergy}.`)
    if (burnedEnergy === 0) why.push('Energy (staked or rented) covered the whole transfer. No TRX was burned for energy.')
  } else if (result === 'OUT_OF_ENERGY') {
    const limitReached = total > 0 && total >= Math.floor((transaction.raw_data.fee_limit ?? 0) / priceThen)
    why.push(limitReached
      ? 'It failed because fee_limit was too low. The TRX is gone and no USDT moved.'
      : 'It failed because the wallet had too little TRX or energy. No USDT moved.')
    next = limitReached ? 'Raise fee_limit to the value of a new estimate.' : 'Check that this wallet still holds the USDT and that the USDT was not sent again later. Only then get energy or TRX for it. https://tronergy.io/usdt-trc20-transfer-failed checks this by the transaction ID.'
  } else {
    why.push('The contract refused the transfer. No USDT moved.')
    next = 'Check the USDT balance of the sender, and whether Tether froze one of the addresses.'
  }
  if (receipt.net_fee) why.push(`It also burned ${trx(receipt.net_fee)} TRX for bandwidth. Rented energy does not cover that.`)
  if (otherSun > 0) why.push(`Another ${trx(otherSun)} TRX is not energy or bandwidth. Usual reasons: a memo, or more than one signature.`)

  return {
    result,
    ...transfer,
    time: new Date(info.blockTimeStamp).toISOString(),
    block: info.blockNumber,
    burnedTrx: { total: trx(info.fee ?? 0), energy: trx(receipt.energy_fee ?? 0), bandwidth: trx(receipt.net_fee ?? 0), other: trx(otherSun) },
    energy: { total, covered, burned: burnedEnergy },
    receiverHeldUsdt,
    why,
    next,
  }
}

export async function explainTx(input, fetchImpl = (...args) => fetch(...args)) {
  const txid = readTxid(input)
  if (!txid) return { status: 'WRONG_INPUT', message: 'Give a transaction ID with 64 hexadecimal characters, or a Tronscan link.' }

  const post = async (node, path, body) => {
    const response = await fetchImpl(`${node}/wallet/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const answer = await response.json()
    if (answer.Error) throw new Error(answer.Error)
    return answer
  }
  const errors = []
  let found = null
  let answered = 0
  for (const node of NODES) {
    try {
      const [transaction, info, parameters] = await Promise.all([
        post(node, 'gettransactionbyid', { value: txid }),
        post(node, 'gettransactioninfobyid', { value: txid }),
        post(node, 'getchainparameters', {}),
      ])
      const energyPrice = parameters.chainParameter?.find(({ key }) => key === 'getEnergyFee')?.value
      if (!energyPrice) throw new Error('no energy price in the answer')
      answered += 1
      if (transaction.raw_data && info.receipt) {
        found = { transaction, info, energyPrice }
        break
      }
    } catch (error) {
      errors.push(`${node}: ${error.message}`)
    }
  }
  if (!found) {
    return answered > 0
      ? { status: 'NOT_FOUND', txid, message: 'No receipt yet. This does not prove that the transfer failed. Ask again in a minute and do not send again.', errors }
      : { status: 'UNREADABLE', txid, message: 'No node answered. Nothing is known about this transfer.', errors }
  }
  const explained = explain(found.transaction, found.info, found.energyPrice)
  if (!explained) return { status: 'NOT_A_USDT_TRANSFER', txid, message: 'This transaction is not a direct transfer of the real USDT contract, so this tool does not explain it.' }

  const { total } = explained.energy
  let today = null
  if (explained.result === 'SUCCESS') {
    const size = total <= 65_000 ? 65_000 : total <= 131_000 ? 131_000 : null
    today = { burnTrx: trx(total * found.energyPrice), rent: null }
    if (size) {
      try {
        const response = await fetchImpl(RATE + size, { signal: AbortSignal.timeout(8_000) })
        const body = await response.json()
        if (!response.ok || body.ok !== true) throw new Error(`HTTP ${response.status}`)
        today.rent = { energy: size, trx: Number(body.priceTrx), quotedAt: body.quotedAt, seller: 'Tronergy (it wrote this script; other sellers have other prices)', order: 'https://tronergy.io/?utm_source=agent-skill&utm_medium=tool&utm_campaign=explain-tron-fee' }
      } catch (error) {
        errors.push(`rental price: ${error.message}`)
      }
    }
  }
  return { status: 'EXPLAINED', txid, ...explained, sameTransferToday: today, errors }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const answer = await explainTx(process.argv[2])
  console.log(JSON.stringify(answer, null, 2))
  process.exitCode = { EXPLAINED: 0, WRONG_INPUT: 1, NOT_A_USDT_TRANSFER: 1 }[answer.status] ?? 2
}
