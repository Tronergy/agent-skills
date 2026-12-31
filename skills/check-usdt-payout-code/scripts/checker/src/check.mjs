// Finds places that send USDT (TRC-20) on TRON and known faults around them. Reads text only, runs nothing.
import { languageOf, parse } from './parse.mjs'

/** Network figures, read on 31 December 2026: getEnergyFee 100 sun, a USDT transfer uses 64,285 or 130,285 energy. */
export const NETWORK = { date: '2026-12-31', sunPerEnergy: 100, energyHolder: 64_285, energyNew: 130_285 }
const FEE_HOLDER = NETWORK.energyHolder * NETWORK.sunPerEnergy
const FEE_NEW = NETWORK.energyNew * NETWORK.sunPerEnergy
const trx = (sun) => String(Number((sun / 1e6).toFixed(2)))

const USDT = /TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t|a614f803b6fd780986a42c78ec9c7f77e6ded13c|usdt|tether/i
const NOT_USDT = /usdtg/i
const TRON = /tron|trc-?20|TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t/i
const LOOKS_AT_COST = /energy|triggerconstant|trigger_constant|account_?resource|get_?account_?net/i
const READS_RESULT = /transaction_?info|receipt|contractRet|contract_ret|shouldPollResponse|only_confirmed|getevent|walletsolidity|solidity_?node|confirmation/i
const WAITS = /\.(wait|result)\(/
const RETRY = /attempt|retr(y|ies)|\btries\b|maxTry|max_try/i
const TEST_PATH = /(^|[/._-])(tests?|test_?utils?|specs?|__tests__|__mocks__|mocks?|fixtures?|e2e|testdata|vectors?)([/._-]|$)/i
const TESTNET = /nile|shasta/i
const MAINNET = /api\.trongrid\.io|mainnet|tronstack|publicnode/i
const FUNCTIONS = new Set(['function_declaration', 'function_expression', 'arrow_function', 'method_definition', 'generator_function_declaration', 'function_definition', 'method_declaration', 'func_literal', 'anonymous_function', 'lambda'])
const LOOPS = new Set(['for_statement', 'while_statement', 'do_statement', 'for_in_statement', 'foreach_statement'])
const CALLS = new Set(['call_expression', 'call', 'member_call_expression', 'function_call_expression', 'nullsafe_member_call_expression', 'scoped_call_expression', 'new_expression', 'object_creation_expression'])
const PAIRS = new Set(['pair', 'array_element_initializer', 'keyed_element'])

const up = (node, test) => {
  for (let at = node.parent; at; at = at.parent) if (test(at)) return at
  return null
}
const named = (node) => (node ? node.namedChildren.filter((child) => child && child.type !== 'comment') : [])
const unquote = (text) => text.replace(/^[bru]*(['"`]+)([\s\S]*?)\1$/i, '$2')
const isString = (node) => /string/.test(node.type)

function calleeOf(call) {
  const target = call.childForFieldName('function') ?? call.childForFieldName('constructor') ?? call.childForFieldName('name')
  if (!target) return { name: '', object: null }
  if (call.type.includes('member_call')) return { name: target.text, object: call.childForFieldName('object') }
  const property = target.childForFieldName('property') ?? target.childForFieldName('attribute') ?? target.childForFieldName('field')
  return property ? { name: property.text, object: target.childForFieldName('object') ?? target.childForFieldName('operand') } : { name: target.text, object: null }
}
const argumentsOf = (call) => named(call.childForFieldName('arguments')).map((node) => (node.type === 'argument' ? named(node).at(-1) : node))
const keyOf = (pair) => unquote((pair.childForFieldName('key') ?? named(pair)[0])?.text ?? '')
const valueOf = (pair) => {
  const value = pair.childForFieldName('value') ?? named(pair).at(-1)
  return value?.type === 'literal_element' ? named(value)[0] : value
}
const pairIn = (container, name) => named(container).find((node) => PAIRS.has(node.type) && name.test(keyOf(node)))
const optionIn = (container, name) => {
  if (!container || !/^(object|dictionary)$/.test(container.type)) return null
  const pair = pairIn(container, name)
  return pair ? valueOf(pair) : named(container).find((node) => node.type === 'shorthand_property_identifier' && name.test(node.text)) ?? null
}

/** Every place that gives a value to a name, so that a constant used far away can be read. */
function collectValues(nodes) {
  const values = new Map()
  const add = (target, value) => {
    if (!target) return
    const name = (target.childForFieldName?.('property') ?? target.childForFieldName?.('attribute') ?? target.childForFieldName?.('name') ?? target).text.replace(/^\$/, '')
    values.set(name, [...(values.get(name) ?? []), value])
  }
  for (const node of nodes) {
    const field = (name) => node.childForFieldName(name)
    if (node.type === 'variable_declarator') add(field('name'), field('value'))
    else if (/^(assignment|assignment_expression)$/.test(node.type)) add(field('left'), field('right'))
    else if (node.type === 'augmented_assignment' || node.type === 'augmented_assignment_expression') add(field('left'), null)
    else if (/^(default_parameter|typed_default_parameter)$/.test(node.type)) add(field('name'), field('value'))
    else if (/^(public_field_definition|field_definition)$/.test(node.type)) add(field('name') ?? field('property'), field('value'))
    else if (/^(required_parameter|optional_parameter)$/.test(node.type)) add(field('pattern'), field('value'))
    else if (node.type === 'assignment_pattern') add(field('left'), field('right'))
    else if (/^(simple_parameter|property_element|const_element)$/.test(node.type)) add(field('name') ?? named(node)[0], field('default_value') ?? (named(node).length > 1 ? named(node).at(-1) : null))
    else if (/^(short_var_declaration|assignment_statement)$/.test(node.type)) {
      const right = named(field('right'))
      named(field('left')).forEach((target, index) => add(target, named(field('left')).length === right.length ? right[index] : null))
    } else if (/^(const_spec|var_spec)$/.test(node.type)) add(field('name'), named(field('value'))[0] ?? null)
    else if (node.type === 'parameter_declaration' || node.type === 'identifier' && /^(parameters|formal_parameters)$/.test(node.parent?.type)) add(field('name') ?? node, null)
  }
  return values
}

/** The number a piece of code stands for, or null when that is not certain. */
function numberOf(node, values, depth = 0) {
  if (!node || depth > 6) return null
  const again = (next) => numberOf(next, values, depth + 1)
  const text = node.text
  if (/^(number|integer|float|int_literal|float_literal)$/.test(node.type)) {
    const number = Number(text.replaceAll('_', '').replace(/n$/, ''))
    return Number.isFinite(number) ? number : null
  }
  if (isString(node) && /^\d+$/.test(unquote(text))) return Number(unquote(text))
  if (/^(parenthesized_expression|as_expression|cast_expression|argument|non_null_expression|keyword_argument|literal_element)$/.test(node.type)) return again(node.childForFieldName('value') ?? (node.type === 'as_expression' ? named(node)[0] : named(node).at(-1)))
  if (/^(binary_expression|binary_operator)$/.test(node.type)) {
    const [left, right] = [again(node.childForFieldName('left')), again(node.childForFieldName('right'))]
    if (left === null || right === null) return null
    return { '*': left * right, '+': left + right, '**': left ** right }[node.childForFieldName('operator')?.text] ?? null
  }
  if (CALLS.has(node.type)) {
    const { name } = calleeOf(node)
    const [first, second] = argumentsOf(node).map(again)
    if (/^(int|Number|BigInt|int64|NewInt|parseInt|String|str|intval)$/.test(name)) return first ?? null
    if (name === 'toSun') return first == null ? null : first * 1e6
    if (name === 'bcmul' && first != null && second != null) return first * second
    return null
  }
  if (/identifier|variable_name|name$|member_expression|member_access_expression|attribute|selector_expression|class_constant_access_expression/.test(node.type)) {
    const name = (node.childForFieldName('property') ?? node.childForFieldName('attribute') ?? node.childForFieldName('field') ?? node.childForFieldName('name') ?? (node.type === 'class_constant_access_expression' ? named(node).at(-1) : node)).text.replace(/^\$/, '')
    const given = values.get(name)
    return given?.length === 1 ? again(given[0]) : null
  }
  return null
}

const textOf = (node, values) => {
  if (!node) return ''
  if (isString(node)) return unquote(node.text)
  const given = values.get(node.text.replace(/^\$/, ''))
  return given?.length === 1 && given[0] && isString(given[0]) ? unquote(given[0].text) : ''
}
const isTransfer = (text) => /^transfer(\(|$)/.test(text.trim())

/** Follows a.b().c().d() outwards and returns every call in the chain by name. */
function chainFrom(call) {
  const chain = new Map([[calleeOf(call).name, call]])
  let top = call
  for (;;) {
    const parent = top.parent
    if (!parent) break
    if (/^(attribute|member_expression)$/.test(parent.type) && parent.childForFieldName('object')?.id === top.id) top = parent
    else if (/^(call|call_expression)$/.test(parent.type) && parent.childForFieldName('function')?.id === top.id) {
      top = parent
      chain.set(calleeOf(parent).name, parent)
    } else if (/^(await|await_expression|parenthesized_expression)$/.test(parent.type)) top = parent
    else break
  }
  return { chain, top }
}

/** All places in the file that build a USDT transfer. `fee`: a node, 'missing' or 'unknown'. */
function findSends(nodes, language, text, values) {
  const sends = []
  const web3 = /web3|ethers|viem/i.test(text)
  for (const node of nodes) {
    if (CALLS.has(node.type)) {
      const { name, object } = calleeOf(node)
      const args = argumentsOf(node)
      if (/^(javascript|typescript|tsx)$/.test(language)) {
        if (name === 'transfer' && object) {
          const { chain, top } = chainFrom(node)
          const send = chain.get('send')
          if (!send || !/tronweb|tronlink/i.test(text)) continue
          const options = argumentsOf(send)[0]
          const fee = optionIn(options, /^feeLimit$/)
          if (!fee && web3) continue
          sends.push({ node: send, top, fee: fee ?? (options && options.type !== 'object' ? 'unknown' : 'default'), library: 'tronweb' })
        } else if (/^triggerSmartContract$/.test(name) && isTransfer(textOf(args[1], values))) {
          const fee = optionIn(args[2], /^feeLimit$/)
          sends.push({ node, top: node, fee: fee ?? (args[2]?.type === 'object' ? 'default' : 'unknown'), library: 'tronweb' })
        }
      } else if (language === 'python') {
        if (name !== 'transfer' || !/functions$/.test(object?.text ?? '')) continue
        const { chain, top } = chainFrom(node)
        if (chain.has('build_transaction') || chain.has('estimate_gas') || chain.has('transact') || chain.has('call')) continue
        if (!chain.has('with_owner') && !/tronpy/.test(text)) continue
        const scope = up(node, (at) => FUNCTIONS.has(at.type)) ?? { text }
        const fee = chain.has('fee_limit') ? argumentsOf(chain.get('fee_limit'))[0]
          : chain.has('build') && !/fee_limit/.test(scope.text) && !/["']fee_limit["']\s*:/.test(text) ? 'default' : 'unknown'
        sends.push({ node, top, fee, library: 'tronpy', chain })
      } else if (language === 'php') {
        if (name === 'triggerSmartContract' && isTransfer(textOf(args[2], values))) sends.push({ node, top: node, fee: args[4] ?? 'unknown', library: 'tron-api' })
      } else if (language === 'go') {
        if (name === 'TRC20Send' && args.length >= 5) sends.push({ node, top: node, fee: args[4], library: 'gotron-sdk' })
        else if (name === 'TriggerContract' && isTransfer(textOf(args[2], values))) sends.push({ node, top: node, fee: args[4] ?? 'unknown', library: 'gotron-sdk' })
      }
    } else if (/^(object|dictionary|array_creation_expression|literal_value)$/.test(node.type)) {
      const selector = pairIn(node, /^function_selector$/)
      const fee = pairIn(node, /^fee_limit$/)
      if (!selector || !fee || !isTransfer(textOf(valueOf(selector), values))) continue
      const scope = up(node, (at) => FUNCTIONS.has(at.type)) ?? { text }
      if (!/triggersmartcontract/i.test(scope.text)) continue
      sends.push({ node, top: node, fee: valueOf(fee), library: 'http' })
    }
  }
  return sends
}

const functionAround = (node) => up(node, (at) => FUNCTIONS.has(at.type))

/** The loop or wrapper that repeats this send after an error, or null. */
function repeater(send) {
  for (let at = send.node.parent, insideTry = false; at; at = at.parent) {
    if (/^try_statement$/.test(at.type)) insideTry = true
    if (LOOPS.has(at.type)) {
      const body = at.childForFieldName('body')
      const head = body ? at.text.slice(0, Math.max(0, body.startIndex - at.startIndex)) : at.text.slice(0, 120)
      if (RETRY.test(head) && (insideTry || /catch|except|err != nil/.test(at.text))) return at
      return null
    }
    if (at.type === 'arguments') {
      const call = at.parent
      const { name } = calleeOf(call)
      if (/^(p?retry|with_?retr(y|ies)|retry_?with\w*|execute_?with_?retry|async_?retry)$/i.test(name)) return call
    }
    if (at.type === 'decorated_definition') return /^@(\w+\.)*(retry|retrying|backoff\.on_exception)\b/m.test(at.text.slice(0, 200)) ? at : null
    if (/^(function_declaration|method_definition|method_declaration)$/.test(at.type)) return null
  }
  return null
}

/** Variables that hold the answer of `call`, or 'dropped' when nobody keeps it, or null when it goes elsewhere. */
function keeper(call) {
  let at = call
  while (at.parent && /^(await|await_expression|parenthesized_expression)$/.test(at.parent.type)) at = at.parent
  const parent = at.parent
  if (!parent) return null
  if (parent.type === 'expression_statement') return 'dropped'
  if (/^(argument_list|arguments)$/.test(parent.type) && /^(print|info|log|debug)$/.test(calleeOf(parent.parent).name)) return 'dropped'
  if (parent.type === 'assignment' || parent.type === 'variable_declarator') {
    const target = parent.childForFieldName('left') ?? parent.childForFieldName('name')
    return target?.type === 'identifier' ? target.text : null
  }
  return null
}

const RULES = {
  'fee-limit-too-low': 'error',
  'fee-limit-default': 'warning',
  'failed-transfer-not-noticed': 'warning',
  'broadcast-answer-not-read': 'warning',
  'sends-again-after-error': 'error',
  'cost-not-checked': 'notice',
  'result-not-read': 'warning',
  'private-key-in-code': 'error',
}
export const ruleNames = Object.keys(RULES)
/** Too rare in public code to measure how often it is right, so it is off until somebody asks for it. */
export const optionalRules = ['sends-again-after-error']
export const defaultRules = ruleNames.filter((rule) => !optionalRules.includes(rule))

function feeFinding(send, values) {
  const missing = send.fee === 'default'
  if (send.fee === 'unknown') return null
  if (missing && !/^(tronpy)$/.test(send.library)) return null
  const sun = missing ? 10_000_000 : numberOf(send.fee, values)
  if (sun === null || sun <= 0 || sun >= FEE_NEW) return null
  const start = missing ? 'No fee limit is set, so tronpy uses its default of 10 TRX.' : `The fee limit is ${trx(sun)} TRX.`
  const advice = `A failed attempt still burns TRX and moves no USDT. The limit also caps rented and staked energy. Take the energy from triggerconstantcontract for this receiver, add 10%, and multiply by getEnergyFee.`
  const problem = sun < FEE_HOLDER
    ? `Every USDT transfer needs more: ${trx(FEE_HOLDER)} TRX, or ${trx(FEE_NEW)} TRX when the receiver holds no USDT (${NETWORK.date}).`
    : `That is enough when the receiver holds USDT (${trx(FEE_HOLDER)} TRX), but a receiver without USDT needs ${trx(FEE_NEW)} TRX (${NETWORK.date}), and the transfer fails.`
  return { rule: missing ? 'fee-limit-default' : 'fee-limit-too-low', node: missing ? send.node : send.fee.startPosition ? send.fee : send.node, message: `${start} ${problem} ${advice}` }
}

/** What a file already does. Give the sum over a project to checkText as `project`. */
export const factsOf = (path, text) => ({
  looksAtCost: LOOKS_AT_COST.test(text),
  readsResult: READS_RESULT.test(text) || languageOf(path) === 'python' && WAITS.test(text),
})

/**
 * Checks one file. `project` tells what the rest of the project does. The two rules about something missing
 * stay silent without it, because one file cannot prove that.
 */
export async function checkText(path, text, { project = null, rules = defaultRules, tests = false } = {}) {
  const language = languageOf(path)
  if (!language || text.length > 1_000_000 || !TRON.test(text)) return { sends: 0, findings: [] }
  if (!tests && TEST_PATH.test(path)) return { sends: 0, findings: [] }
  const tree = await parse(path, text)
  try {
    const nodes = []
    const cursor = tree.walk()
    for (let go = true; go;) {
      if (cursor.nodeIsNamed) nodes.push(cursor.currentNode)
      if (cursor.gotoFirstChild()) continue
      while (go && !cursor.gotoNextSibling()) go = cursor.gotoParent()
    }
    cursor.delete()
    const values = collectValues(nodes)
    const comments = nodes.filter(({ type }) => type === 'comment')
    const code = comments.reduceRight((rest, node) => rest.slice(0, node.startIndex) + rest.slice(node.endIndex), text)
    if (TESTNET.test(code) && !MAINNET.test(code)) return { sends: 0, findings: [] }
    const found = []
    const own = factsOf(path, text)
    const sends = USDT.test(code) && !(NOT_USDT.test(code) && !code.includes('TR7NHq')) ? findSends(nodes, language, code, values) : []

    for (const send of sends) {
      const fee = feeFinding(send, values)
      if (fee) found.push(fee)
      const loop = repeater(send)
      if (loop && !/transaction_?info|gettransaction|get_transaction/i.test(loop.text)) {
        found.push({ rule: 'sends-again-after-error', node: send.node, message: 'This builds and sends a new transfer again after an error. A timeout does not prove that the first one failed, so the receiver can be paid twice. Sign once, keep the transaction ID before sending, repeat only the broadcast of the same signed transaction, and build a new one only after it has expired and gettransactioninfobyid still shows nothing.' })
      }
    }

    if (sends.length > 0 && language === 'python') {
      for (const node of nodes) {
        if (node.type !== 'call') continue
        const { name, object } = calleeOf(node)
        if (name !== 'wait' || !/broadcast\(\)$/.test(object?.text ?? '')) continue
        const scope = functionAround(node) ?? tree.rootNode
        if (!sends.some((send) => (functionAround(send.node) ?? tree.rootNode).id === scope.id && (send.top.startIndex <= node.startIndex))) continue
        const kept = keeper(node)
        const read = kept && kept !== 'dropped' && new RegExp(`\\b${kept}\\s*(\\[|\\.|\\bin\\b)|return[^\\n]*\\b${kept}\\b|in ${kept}\\b|[(,]\\s*${kept}\\s*[,)]`).test(scope.text.replace(/(print|log\w*\.\w+)\([^\n]*\)/g, ''))
        if (kept === null || read || /\.result\(|get_transaction_info/.test(scope.text)) continue
        found.push({ rule: 'failed-transfer-not-noticed', node, message: 'wait() of tronpy returns the receipt and does not raise when the transfer failed on the chain. Nothing here looks at the receipt, so a failed transfer (for example OUT_OF_ENERGY) passes as paid. Use .result() in place of .wait(): it raises an error. Do not test its value, which is False for USDT also after success. Or check that receipt["receipt"]["result"] is "SUCCESS".' })
      }
    }

    if (sends.length > 0 && /^(javascript|typescript|tsx)$/.test(language)) {
      for (const node of nodes) {
        if (node.type !== 'call_expression' || calleeOf(node).name !== 'sendRawTransaction') continue
        const scope = functionAround(node) ?? tree.rootNode
        if (!sends.some((send) => (functionAround(send.node) ?? tree.rootNode).id === scope.id)) continue
        const kept = keeper(node)
        if (kept === null) continue
        if (kept === 'dropped' ? own.readsResult : new RegExp(`(?<!//\\s*)console\\.\\w+\\([^\\n]*\\b${kept}\\s*\\)`).test(scope.text)) continue
        const read = kept !== 'dropped' && new RegExp(`\\b${kept}\\s*(\\?\\.|\\.|\\[['"])\\s*(result|code|message)\\b|\\{[^}]*\\b(result|code|message)\\b[^}]*\\}\\s*=\\s*${kept}\\b|return\\s+${kept}\\s*[;\\n]|[(,{:]\\s*${kept}\\s*[,)}]`).test(scope.text)
        if (read) continue
        found.push({ rule: 'broadcast-answer-not-read', node, message: 'sendRawTransaction does not throw when the node refuses the transaction. It returns an object without result: true, and still with the transaction in it. Check that result is true, and read code and message when it is not.' })
      }
    }

    if (sends.length > 0 && project !== null) {
      const first = sends[0]
      if (!own.looksAtCost && !project.looksAtCost) {
        found.push({ rule: 'cost-not-checked', nodes: sends.map((send) => send.node), node: first.node, message: `Nothing in this repository asks the network what a transfer costs. Without energy in the wallet, a USDT transfer burns ${trx(FEE_HOLDER)} TRX when the receiver holds USDT and ${trx(FEE_NEW)} TRX when they do not (${NETWORK.date}). Before sending, call triggerconstantcontract with the real receiver to get the energy, and getaccountresource to see what the wallet has. Staked or rented energy costs less than burning.` })
      }
      if (!own.readsResult && !project.readsResult && !found.some(({ rule }) => rule === 'failed-transfer-not-noticed')) {
        found.push({ rule: 'result-not-read', nodes: sends.map((send) => send.node), node: first.node, message: 'Nothing in this repository reads the result of the transaction. A transaction ID only says that a node accepted it. The transfer can still fail on the chain, burn TRX and move no USDT. Before you mark it as paid, call gettransactioninfobyid until it has a receipt, and check that receipt.result is SUCCESS.' })
      }
    }

    for (const node of nodes) {
      if (!isString(node) || /content|fragment/.test(node.type)) continue
      const value = unquote(node.text)
      if (!/^(0x)?[0-9a-f]{64}$/i.test(value) || new Set(value.toLowerCase().replace(/^0x/, '')).size < 9) continue
      const holder = up(node, (at) => /^(variable_declarator|assignment|assignment_expression|pair|array_element_initializer|keyed_element|const_spec|var_spec|short_var_declaration|property_element|const_element|public_field_definition|field_definition|default_parameter|typed_default_parameter|keyword_argument)$/.test(at.type) || CALLS.has(at.type) && /^(PrivateKey|setPrivateKey|fromPrivateKey|HexToECDSA|TronWeb)$/.test(calleeOf(at).name) || /statement|block|body/.test(at.type))
      if (!holder || /statement|block|body/.test(holder.type) && holder.type !== 'short_var_declaration') continue
      const label = CALLS.has(holder.type) ? 'privateKey' : (holder.childForFieldName('name') ?? holder.childForFieldName('left') ?? holder.childForFieldName('key') ?? holder.childForFieldName('property') ?? named(holder)[0])?.text ?? ''
      if (!/priv(ate)?_?-?key|priv_?hex|secret_?key|owner_?key|^['"$]*(pk|priv|pri_?key)['"]*$/i.test(label) || /pub/i.test(label)) continue
      found.push({ rule: 'private-key-in-code', node, message: 'This looks like a private key written in the code. Everyone who can read the repository or its history can empty the wallet. Move the money to a new wallet, then load the new key from a secret store or an environment variable. Deleting the line is not enough.' })
    }

    const lines = text.split('\n')
    const ignored = ({ node }) => [node.startPosition.row, node.startPosition.row - 1].some((row) => /tron-check-ignore/.test(lines[row] ?? ''))
    return {
      sends: sends.length,
      findings: found.filter((finding) => rules.includes(finding.rule) && !ignored(finding)).map(({ rule, node, nodes: others, message }) => ({
        rule,
        level: RULES[rule],
        path,
        line: node.startPosition.row + 1,
        endLine: node.endPosition.row + 1,
        lines: (others ?? [node]).map((at) => [at.startPosition.row + 1, at.endPosition.row + 1]),
        message,
      })),
    }
  } finally {
    tree.delete()
  }
}
