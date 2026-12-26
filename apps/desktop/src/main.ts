import { app, BrowserWindow, dialog, Menu, shell, utilityProcess, type UtilityProcess } from 'electron'
import { join } from 'node:path'

const MAC = process.platform === 'darwin'
let server: UtilityProcess | undefined, window: BrowserWindow | undefined, stopping = false

/** Starts the app's local server in a process of its own, and gives its address. */
function start(): Promise<string> {
  return new Promise((ready) => {
    const mine = server = utilityProcess.fork(join(process.resourcesPath, 'kit/server.mjs'), [], { stdio: 'pipe', serviceName: 'SS Designer server' })
    let said = ''
    mine.stdout?.resume()
    mine.stderr?.on('data', (d: Buffer) => { said = `${said}${d}`.slice(-1500) })
    mine.once('message', ({ port }: { port: number }) => ready(`http://127.0.0.1:${port}`))
    mine.once('exit', () => {
      server = undefined
      if (stopping) return app.quit()
      const again = dialog.showMessageBoxSync({ type: 'error', message: 'SS Designer stopped unexpectedly.', detail: `Everything you saved is still there.\n\n${said}`.trim(), buttons: ['Start again', 'Quit'], defaultId: 0, cancelId: 1 }) === 0
      if (again) app.relaunch()
      app.exit(1)
    })
  })
}

function open(address: string) {
  const w = window = new BrowserWindow({ width: 1440, height: 900, minWidth: 800, minHeight: 560, backgroundColor: '#0b0c10', autoHideMenuBar: true })
  // Without this a window with unsaved edits just does not close, and says nothing.
  w.webContents.on('will-prevent-unload', (e) => {
    if (dialog.showMessageBoxSync(w, { type: 'warning', message: 'Leave without saving?', detail: 'Your changes on this screen are not saved yet and will be lost.', buttons: ['Leave without saving', 'Cancel'], defaultId: 1, cancelId: 1 }) === 0) e.preventDefault()
  })
  // This window only ever shows the app. Links and manuals open in the browser.
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) void shell.openExternal(url); return { action: 'deny' } })
  w.webContents.on('will-navigate', (e) => { if (new URL(e.url).origin !== address) e.preventDefault() })
  w.on('closed', () => { window = undefined })
  void w.loadURL(address)
}

/**
 * Projects remember where the app is, for their ssd command. From the disk image, or from the hidden place where macOS runs a
 * download that was not moved yet, that place is gone the next time.
 */
function moved(): boolean {
  if (!MAC || !/^\/Volumes\/|\/AppTranslocation\//.test(process.execPath)) return false
  if (dialog.showMessageBoxSync({ type: 'info', message: 'Move SS Designer to the Applications folder?', detail: 'It has to stay in one place, because your projects remember where it is.', buttons: ['Move', 'Quit'], defaultId: 0, cancelId: 1 }) === 0) {
    try { if (app.moveToApplicationsFolder()) return true } catch { /* said below */ }
    dialog.showErrorBox('SS Designer could not be moved', 'Drag it to the Applications folder in Finder, and open it from there.')
  }
  app.quit()
  return true
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (window?.isMinimized()) window.restore(); window?.focus() })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', (e) => {
    if (!server) return
    e.preventDefault()
    if (!stopping) { stopping = true; server.postMessage('stop') }
  })
  void app.whenReady().then(async () => {
    Menu.setApplicationMenu(Menu.buildFromTemplate([...(MAC ? [{ role: 'appMenu' as const }] : []), { role: 'fileMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]))
    if (!moved()) open(await start())
  })
}
