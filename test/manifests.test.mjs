import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import plugin, { skills } from '../opencode.js'

const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url)))
const manifests = ['plugin.json', '.claude-plugin/plugin.json', 'gemini-extension.json', 'package.json'].map(read)

test('every manifest has the same version and text', () => {
  assert.equal(new Set(manifests.map(({ version }) => version)).size, 1)
  assert.equal(new Set([...manifests, read('.claude-plugin/marketplace.json').plugins[0]].map(({ description }) => description)).size, 1)
})

test('every manifest uses the read-only server', () => {
  const { url } = read('mcp.json').mcpServers.tronergy
  assert.match(url, /\/mcp\/read-only$/)
  assert.equal(read('gemini-extension.json').mcpServers.tronergy.url, url)
})

test('each skill is named like its folder and its text fits the limit of 1,024 characters', () => {
  for (const id of readdirSync(new URL('../skills', import.meta.url))) {
    const text = readFileSync(new URL(`../skills/${id}/SKILL.md`, import.meta.url), 'utf8')
    assert.equal(/^name: (.+)$/m.exec(text)[1], id)
    assert.ok(/^description: (.+)$/m.exec(text)[1].length <= 1024)
  }
})

test('the OpenCode plugin adds all skills and keeps a server that the user already has', async () => {
  const added = []
  const servers = new Map([['tronergy', { type: 'remote', url: 'own' }]])
  await plugin.setup({
    skill: { transform: async (change) => change({ add: (skill) => added.push(skill.id) }) },
    mcp: { transform: async (change) => change({ get: (name) => servers.get(name), set: (name, value) => servers.set(name, value) }) },
  })
  assert.deepEqual(added, skills.map(({ id }) => id))
  assert.equal(servers.get('tronergy').url, 'own')
  assert.ok(skills.every(({ description, content }) => description && content.startsWith('# ')))
})
