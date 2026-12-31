// OpenCode plugin: adds the skills of this repository and the read-only price server.
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = new URL('./skills/', import.meta.url)
const { tronergy } = JSON.parse(readFileSync(new URL('./mcp.json', import.meta.url), 'utf8')).mcpServers

export const skills = readdirSync(root).map((id) => {
  const file = new URL(`./${id}/SKILL.md`, root)
  const [, head, content] = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(readFileSync(file, 'utf8'))
  return { id, name: id, description: /^description: (.+)$/m.exec(head)[1], path: fileURLToPath(file), content: content.trim() }
})

export default {
  id: 'usdt-on-tron',
  async setup(ctx) {
    await ctx.skill.transform((editor) => { for (const skill of skills) editor.add(skill) })
    await ctx.mcp.transform((editor) => { if (!editor.get('tronergy')) editor.set('tronergy', { type: 'remote', url: tronergy.url }) })
  },
}
