// Turns source text into a syntax tree. Same parser and grammars as VS Code (vendor/, MIT).
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const vendor = new URL('../vendor/', import.meta.url)
const { Parser, Language } = createRequire(import.meta.url)(fileURLToPath(new URL('tree-sitter.cjs', vendor)))
const GRAMMARS = {
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'tsx',
  py: 'python', php: 'php', go: 'go',
}
const parsers = new Map()
let ready

export const languageOf = (path) => GRAMMARS[/\.([a-z]+)$/i.exec(path)?.[1].toLowerCase()] ?? null

export async function parse(path, text) {
  const name = languageOf(path)
  if (!name) return null
  ready ??= Parser.init({ locateFile: (file) => fileURLToPath(new URL(file, vendor)) })
  await ready
  if (!parsers.has(name)) {
    const parser = new Parser()
    parser.setLanguage(await Language.load(fileURLToPath(new URL(`tree-sitter-${name}.wasm`, vendor))))
    parsers.set(name, parser)
  }
  return parsers.get(name).parse(text)
}
