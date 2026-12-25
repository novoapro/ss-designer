import { execFileSync, execSync } from 'node:child_process'

/** Runs the ssd command inside a project's folder, as an agent there would: through the file the app put there for this system. */
export function ssdIn(cwd: string, env: Record<string, string> = {}) {
  const options = { cwd, encoding: 'utf8' as const, stdio: 'pipe' as const, env: { ...process.env, ...env } }
  return (...args: string[]): string => process.platform === 'win32' ? execSync(['.\\ssd.cmd', ...args.map((a) => `"${a}"`)].join(' '), options) : execFileSync('./ssd', args, options)
}
