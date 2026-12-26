import { APP_DATA, Workspace } from '@ssd/model'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { createApp } from '../../server/src/app.ts'

/** Electron's line to the window's process. */
const main = (process as unknown as { parentPort: { postMessage(m: unknown): void; on(event: 'message', then: () => void): void } }).parentPort
const kit = import.meta.dirname, app = createApp(new Workspace(process.env.SSD_DATA ?? APP_DATA, kit), join(kit, 'web'))

/** Always the same port when possible: the page's own settings, such as hidden tracks, are kept per address. Not the one of "npm start", so both can run. */
function listen(port: number) {
  const server = app.listen(port, '127.0.0.1', (e?: Error) => {
    if (!e) return main.postMessage({ port: (server.address() as AddressInfo).port })
    if (port === 0) throw e
    listen(0)
  })
}
listen(Number(process.env.PORT ?? 4171))
// Writing to a project is never interrupted: this message is only read when nothing is being written.
main.on('message', () => process.exit(0))
