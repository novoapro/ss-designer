import { ask } from '../dialog'

/** Agreed to once, until the page is loaded again. Never remembered longer: someone else may be looking next time. */
let mayFlash = false
export async function allowFlashes(): Promise<boolean> {
  return mayFlash ||= await ask({ title: 'Show real strobe flashes?', body: <p>The picture will flash up to 20 times a second. Do not use this when anyone who can see this screen has photosensitive epilepsy or feels unwell from flashing light.</p>, ok: 'Show flashes' })
}
