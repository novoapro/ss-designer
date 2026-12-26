// Puts everything the desktop app is made of in dist/: main.mjs for Electron, and kit/, the files that are copied next to it as they are.
import { build } from 'esbuild'
import { cpSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { build as buildWeb } from 'vite'

const here = import.meta.dirname, root = join(here, '../..'), dist = join(here, 'dist'), kit = join(dist, 'kit')
rmSync(dist, { recursive: true, force: true })
const bundle = (from, to, options = {}) => build({ entryPoints: [join(root, from)], outfile: to, bundle: true, platform: 'node', format: 'esm', target: 'node24', logLevel: 'warning', ...options })
// Express is CommonJS and asks for Node's own modules with require.
const banner = { js: "import { createRequire as ssdRequire } from 'node:module'; const require = ssdRequire(import.meta.url);" }
await Promise.all([
  bundle('apps/desktop/src/main.ts', join(dist, 'main.mjs'), { external: ['electron'] }),
  bundle('apps/desktop/src/server.ts', join(kit, 'server.mjs'), { banner }),
  bundle('packages/cli/src/main.ts', join(kit, 'cli.mjs'), { banner }),
  buildWeb({ root: join(root, 'apps/web'), configFile: join(root, 'apps/web/vite.config.ts'), logLevel: 'warn', build: { outDir: join(kit, 'web'), emptyOutDir: true, chunkSizeWarningLimit: 2000 } }),
])
for (const [from, to] of [['skills', 'skills'], ['rules', 'rules'], ['apps/desktop/kit', '.']]) cpSync(join(root, from), join(kit, to), { recursive: true, preserveTimestamps: true, filter: (f) => !f.endsWith('.DS_Store') })
