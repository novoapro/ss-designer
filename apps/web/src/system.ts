/** The app only answers on the computer it runs on, so the browser knows which one that is. */
export const WINDOWS = /Windows/.test(navigator.userAgent)
export const TRASH = WINDOWS ? 'Recycle Bin' : 'Trash'
export const JUMP_KEY = WINDOWS ? 'Ctrl K' : '⌘K'
export const SHELL = WINDOWS ? 'PowerShell' : 'Terminal'
export const EXAMPLE = WINDOWS ? 'C:\\Users\\you\\Music\\SoundSwitch\\Home.ssproj' : '/Users/you/Music/SoundSwitch/Home.ssproj'
/** Single quotes, so PowerShell reads nothing in the path as code. Older ones do not know "&&". */
export const claudeIn = (path: string) => (WINDOWS ? `cd -LiteralPath '${path.replaceAll("'", "''")}'; claude` : `cd "${path}" && claude`)
