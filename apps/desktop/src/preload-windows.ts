/** Native Windows caption palette synchronization. */
import { ipcRenderer } from 'electron'
import { DESKTOP_IPC } from './ipc.ts'

/**
 * Document attribute a full-window startup sequence sets while it owns the
 * window, so the caption buttons hide with it. The startup package sets and
 * clears it; this file only reads it.
 */
const SPLASH_ATTRIBUTE = 'data-dsh-splash'

/** Caption colour used while the startup sequence owns the window. */
const TRANSPARENT = 'rgba(0, 0, 0, 0)'

/** Mirror the workspace palette to the Windows native title bar overlay. */
export function syncWindowsAppearance(): void {
  const probe = document.createElement('span')
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;background-color:var(--dsw-specific-sidebar-fill);color:var(--dsw-alias-label-primary)'
  document.body.append(probe)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (context === null) throw new Error('Desktop caption requires a 2D canvas context')
  const nativeColor = (color: string): string => {
    context.clearRect(0, 0, 1, 1)
    context.fillStyle = color
    context.fillRect(0, 0, 1, 1)
    const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data
    return `rgba(${red}, ${green}, ${blue}, ${Number(alpha) / 255})`
  }
  let previous = ''
  const send = (): void => {
    // A startup sequence paints the whole window, captions included: while it
    // owns the window the buttons must vanish with the chrome they sit on.
    const splash = document.documentElement.hasAttribute(SPLASH_ATTRIBUTE)
    const style = getComputedStyle(probe)
    const color = splash ? TRANSPARENT : nativeColor(style.backgroundColor)
    const symbolColor = splash ? TRANSPARENT : nativeColor(style.color)
    const values = [color, symbolColor]
    const current = JSON.stringify(values)
    if (current === previous) return
    previous = current
    ipcRenderer.send(DESKTOP_IPC.windowsAppearance, ...values)
  }
  const observer = new MutationObserver(send)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: [SPLASH_ATTRIBUTE] })
  observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'style'] })
  observer.observe(document.head, { childList: true, subtree: true, characterData: true })
  document.head.addEventListener('load', send, true)
  window.addEventListener('pagehide', () => {
    observer.disconnect()
    probe.remove()
    document.head.removeEventListener('load', send, true)
  }, { once: true })
  send()
}
