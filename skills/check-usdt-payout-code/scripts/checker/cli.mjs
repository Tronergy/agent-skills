#!/usr/bin/env node
// Use: node cli.mjs [FOLDER or FILE] [--json]. Only reads. Exit code 1 when an error is found, 2 when it could not check.
import { statSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { checkProject } from './src/project.mjs'

const args = process.argv.slice(2)
const json = args.includes('--json')
const target = resolve(args.find((arg) => !arg.startsWith('--')) ?? '.')
try {
  const file = statSync(target).isFile()
  const { files, sends, findings } = await checkProject(file ? dirname(target) : target, { withoutGit: true, only: file ? new Map([[basename(target), null]]) : null })
  if (json) console.log(JSON.stringify({ files, sends, findings }, null, 2))
  else {
    for (const { path, line, level, rule, message } of findings) console.log(`${path}:${line}  ${level}  ${rule}\n  ${message}\n`)
    console.log(`${files} files read, ${sends} places that send USDT on TRON, ${findings.length} findings.`)
    if (file) console.log('Only the folder of this file was looked at for the check of cost and result. Give the project folder for the full answer.')
  }
  process.exitCode = findings.some(({ level }) => level === 'error') ? 1 : 0
} catch (error) {
  console.error(error.message)
  process.exitCode = 2
}
