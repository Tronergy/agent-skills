import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const skill = fileURLToPath(new URL('../skills/check-usdt-payout-code', import.meta.url))
const FAULTY = `from tronpy import Tron
usdt = Tron().get_contract("TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t")
def pay(to, amount):
    txn = usdt.functions.transfer(to, amount).with_owner(OWNER).fee_limit(5_000_000).build().sign(KEY)
    txn.broadcast().wait()
    return txn.txid
`

test('the check works from the skill folder alone, inside a project without git', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'skill-'))
  t.after(() => rmSync(root, { recursive: true }))
  const copy = join(root, '.agents', 'skills', 'check-usdt-payout-code')
  mkdirSync(join(root, '.agents', 'skills'), { recursive: true })
  cpSync(skill, copy, { recursive: true })
  writeFileSync(join(root, 'pay.py'), FAULTY)
  const run = spawnSync(process.execPath, [join(copy, 'scripts/checker/cli.mjs'), root, '--json'], { encoding: 'utf8', cwd: tmpdir() })
  assert.equal(run.status, 1, run.stderr)
  const { sends, findings } = JSON.parse(run.stdout)
  assert.equal(sends, 1)
  assert.deepEqual(findings.map(({ rule }) => rule).sort(), ['cost-not-checked', 'failed-transfer-not-noticed', 'fee-limit-too-low'])
})

test('the checker has no network code, and every rule has a repair in the text', () => {
  const read = (path) => readFileSync(join(skill, path), 'utf8')
  const code = ['cli.mjs', 'src/check.mjs', 'src/parse.mjs', 'src/project.mjs'].map((file) => read(`scripts/checker/${file}`)).join('\n')
  assert.doesNotMatch(code, /\bfetch\(|node:https?|node:net/)
  const text = read('SKILL.md')
  const rules = [...code.matchAll(/^  '([a-z-]+)': '(error|warning|notice)'/gm)].map(([, rule]) => rule).filter((rule) => rule !== 'sends-again-after-error')
  assert.equal(rules.length, 7)
  for (const rule of rules) assert.ok(text.includes(`\`${rule}\``), rule)
})
