// Reads the source files that git knows in a folder and checks them.
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { checkText, factsOf } from './check.mjs'
import { languageOf } from './parse.mjs'

const SOURCE = /\.(jsx?|mjs|cjs|tsx?|mts|cts|py|php|go|java|kt|rb|rs|cs|vue|svelte|scala|swift|dart)$/i
const THIRD_PARTY = /(^|\/)(node_modules|vendor|dist|build|\.next|third_party|site-packages|\.(agents|claude|codex|cursor|gemini|opencode|venv))\/|\.min\.js$/
const TOO_BIG = 1_000_000
const MOST_FILES = 20_000

/** For a folder that git does not know. Hidden folders and links are left out. */
function walk(root) {
  const paths = []
  const folders = ['']
  while (folders.length > 0) {
    const folder = folders.pop()
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
      const path = folder ? `${folder}/${entry.name}` : entry.name
      if (entry.isDirectory()) { if (!entry.name.startsWith('.') && !THIRD_PARTY.test(`${path}/`)) folders.push(path) }
      else if (entry.isFile()) paths.push(path)
      if (paths.length > MOST_FILES) throw new Error(`More than ${MOST_FILES} files in ${root}. Give the folder of your project.`)
    }
  }
  return paths
}

/**
 * `only`: a map from path to a set of changed lines, or to null for a whole file. Without it all files are checked.
 * `withoutGit`: read the folder itself when git knows no source file in it.
 */
export async function checkProject(root, { only = null, rules, withoutGit = false } = {}) {
  let list
  try {
    list = execFileSync('git', ['-c', 'safe.directory=*', '-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (error) {
    if (!withoutGit) throw new Error(`Git could not list the files of ${root}. In a workflow, run actions/checkout before this action. ${error.stderr ?? error.message}`)
  }
  const isSource = (path) => SOURCE.test(path) && !THIRD_PARTY.test(path)
  let paths = (list ?? '').split('\0').filter(isSource)
  if (withoutGit && paths.length === 0) paths = walk(root).filter(isSource) // not a repository, or a folder that git ignores
  const project = { looksAtCost: false, readsResult: false }
  const read = (path) => {
    try {
      const full = join(root, path)
      return statSync(full).size > TOO_BIG ? null : readFileSync(full, 'utf8')
    } catch {
      return null
    }
  }
  for (const path of paths) {
    if (project.looksAtCost && project.readsResult) break
    const text = read(path)
    if (text === null) continue
    const facts = factsOf(path, text)
    project.looksAtCost ||= facts.looksAtCost
    project.readsResult ||= facts.readsResult
  }
  const result = { files: 0, sends: 0, findings: [] }
  for (const path of paths) {
    if (!languageOf(path) || only && !only.has(path)) continue
    const text = read(path)
    if (text === null) continue
    const { sends, findings } = await checkText(path, text, { project, rules })
    result.files += 1
    result.sends += sends
    const changed = only?.get(path)
    const touched = ([from, to]) => { for (let line = from; line <= to; line += 1) if (changed.has(line)) return true; return false }
    for (const { lines, ...finding } of findings) {
      const range = changed ? lines.find(touched) : lines[0]
      if (range) result.findings.push({ ...finding, line: range[0], endLine: range[1] })
    }
  }
  return result
}
