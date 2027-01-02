// Pack each public package and check its metadata, exports and type declarations.
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { listArchives, packageCommand, root } from './workspace.ts'

const output = join(root, 'artifacts/packages')
rmSync(output, { recursive: true, force: true })

function pnpm(...args: string[]): void {
  execFileSync(...packageCommand('pnpm', args), { cwd: root, stdio: 'inherit' })
}

for (const { name, file } of listArchives()) {
  pnpm('--filter', name, 'pack', '--pack-destination', output)
  pnpm('exec', 'publint', 'run', file, '--strict')
  // The packages hold ES modules alone, which current Node.js can also load with require.
  pnpm('exec', 'attw', file, '--profile', 'esm-only')
}
