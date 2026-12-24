import { Workspace } from '@ssd/model'
import { join, resolve } from 'node:path'
import { createApp } from './app.ts'

const root = resolve(import.meta.dirname, '../../..')
const port = Number(process.env.PORT ?? 4170)
createApp(new Workspace(process.env.SSD_DATA ?? join(root, 'data'), root), process.env.SSD_WEB ?? join(root, 'apps/web/dist'))
  .listen(port, '127.0.0.1', (e?: Error) => {
    if (e) { console.error(`Could not start on port ${port}: ${e.message}`); process.exit(1) }
    console.log(`SoundSwitch Designer is running at http://localhost:${port}`)
  })
