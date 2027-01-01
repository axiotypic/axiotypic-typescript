import { expect, test } from 'vitest'
import { packageCommand } from '../workspace.ts'

const args = ['pack', '--pack-destination', 'packages $5']
const execPath = 'C:/Program Files/nodejs/node.exe'

test('npm runs through Node on Windows and keeps each argument intact', () => {
  const host = { platform: 'win32', execPath, env: {} } as const
  expect(packageCommand('npm', args, host)).toEqual([
    execPath,
    ['C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js', ...args],
  ])
})

test('Windows pnpm scripts can use either the JavaScript entry point or the standalone executable', () => {
  const host = (path: string) => ({ platform: 'win32', execPath, env: { npm_execpath: path } }) as const
  const cli = 'C:/tools/pnpm.cjs'
  const binary = 'C:/tools/pnpm.exe'
  expect(packageCommand('pnpm', args, host(cli))).toEqual([execPath, [cli, ...args]])
  expect(packageCommand('pnpm', args, host(binary))).toEqual([binary, args])
  expect(packageCommand('pnpm', args, host('C:/tools/npm-cli.js'))).toEqual(['pnpm', args])
})
