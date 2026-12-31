import { randomUUID } from 'node:crypto'
import { BrowserWindow, session } from 'electron'
import {
  chatFontRange,
  clamp,
  maxVisualHeight,
  visualHeight,
  visualSource,
  type Paper,
  type VisualLayout,
} from '../shared/model'
import { papers } from '../shared/paper'
import { canvasVisualLayout } from '../shared/canvas'
import { checkFigureState, type FigureAction } from '../shared/figure'
import header from './visual.html?raw'
import figure from './figure.html?raw'

// A document gets one navigation on a dedicated protocol, never the reader's
// origin, preload or resource handler. Neither the source nor a path goes in
// the URL. The timer also covers a chat closed before its frame mounts.
const documents = new Map<string, { html: string; timer: NodeJS.Timeout }>()
export const visualScheme = 'rillo-visual'

// Only known book colors enter the frame's stylesheet, never CSS from IPC.
function visualPaper({ paper }: VisualLayout) {
  return paper && Object.hasOwn(papers, paper) ? papers[paper] : undefined
}

export function visualURL(source: string, layout: VisualLayout, state?: FigureAction[]) {
  const html = visualSource(source)
  const url = visualScheme + '://frame/' + randomUUID()
  const size = clamp(layout.fontSize, chatFontRange.min, chatFontRange.max)
  const paper = visualPaper(layout)
  const colors = paper
    ? `--background:${paper.bg};--foreground:${paper.ink};--accent:${paper.accent};
       --muted-foreground:color-mix(in srgb,var(--foreground) 75%,var(--background));
       --muted:color-mix(in srgb,var(--foreground) 7%,var(--background));
       --border:color-mix(in srgb,var(--foreground) 17%,var(--background));`
    : ''
  const style = `<style>:root{color-scheme:${layout.dark ? 'dark' : 'light'};font-size:${size}px;${colors}}</style>`
  let controls = ''
  if (state !== undefined && paper) {
    checkFigureState(state)
    controls = figure.replace(
      'data-state=""',
      'data-state="' + encodeURIComponent(JSON.stringify(state)) + '"',
    )
  }
  const timer = setTimeout(() => documents.delete(url), 30000).unref()
  documents.set(url, { html: header + style + controls + html, timer })
  return url
}

export function visualResource(request: Request) {
  const entry = documents.get(request.url)
  if (!entry || request.method !== 'GET') return new Response(null, { status: 404 })
  documents.delete(request.url)
  clearTimeout(entry.timer)
  return new Response(entry.html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy':
        "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors rillo://app",
      'Connection-Allowlist': '()',
      'Permissions-Policy':
        'camera=(), microphone=(), geolocation=(), clipboard-read=(), clipboard-write=(), fullscreen=(), display-capture=(), payment=(), usb=()',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-DNS-Prefetch-Control': 'off',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

export function isVisualURL(url: string) {
  return documents.has(url)
}

function previewSession(canvas: boolean) {
  // Chromium remembers zoom per origin in a session. A 2× still must not
  // change layout in a later 1× chat preview (or a simultaneous one).
  const partition = canvas ? 'rillo-visual-canvas' : 'rillo-visual-preview'
  const isolated = session.fromPartition(partition, { cache: false })
  if (!isolated.protocol.isProtocolHandled(visualScheme)) {
    isolated.protocol.handle(visualScheme, visualResource)
    isolated.setPermissionCheckHandler(() => false)
    isolated.setPermissionRequestHandler((_, __, cb) => cb(false))
    isolated.webRequest.onBeforeRequest(({ url, resourceType }, cb) =>
      cb({
        cancel: resourceType === 'mainFrame' ? !isVisualURL(url) : !/^(data:|blob:)/.test(url),
      }),
    )
  }
  return isolated
}

// Measure outside the generated script's world. A pair of animation frames
// lets the first render (including canvas drawing) reach the page.
const measureDocument = `new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
  const root = document.documentElement
  resolve({
    height: Math.ceil(root.getBoundingClientRect().height),
    width: root.scrollWidth,
    viewport: innerHeight,
  })
})))`

// Check the same document the reader will see, in a disposable, unprivileged
// window. Never capture the reader window, even if the chat is closed.
export async function previewVisual(
  html: string,
  layout: VisualLayout,
  signal: AbortSignal,
  screenshot: boolean | 'canvas',
  state?: FigureAction[],
) {
  signal.throwIfAborted()
  // Give the still enough pixels for zooming and handwriting without
  // changing the responsive layout of the HTML at its initial canvas size.
  const scale = screenshot === 'canvas' ? 2 : 1
  const preview = new BrowserWindow({
    show: false,
    focusable: false,
    skipTaskbar: true,
    frame: false,
    width: layout.width * scale,
    height: screenshot === 'canvas' ? maxVisualHeight * scale : screenshot ? 1200 : 640,
    backgroundColor: visualPaper(layout)?.bg ?? (layout.dark ? '#292927' : '#ffffff'),
    webPreferences: {
      session: previewSession(screenshot === 'canvas'),
      zoomFactor: scale,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      offscreen: true,
      backgroundThrottling: false,
      spellcheck: false,
    },
  })
  const contents = preview.webContents
  contents.setAudioMuted(true)
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-frame-navigate', (event) => event.preventDefault())
  const warnings: string[] = []
  let failure: string | undefined
  contents.on('console-message', ({ level, message }) => {
    if (level === 'error') failure ??= message.slice(0, 300)
    if (level === 'warning' && warnings.length < 5) warnings.push(message.slice(0, 300))
  })
  const draw = async () => {
    if (screenshot === 'canvas') {
      // Unlike an embedded figure, this top-level document would inherit
      // the OS media query. Override it only in the disposable renderer.
      await preview.loadURL('about:blank')
      contents.debugger.attach()
      await contents.debugger.sendCommand('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-color-scheme', value: layout.dark ? 'dark' : 'light' }],
      })
    }
    await preview.loadURL(visualURL(html, layout, state))
    const measure = (): Promise<{ height: number; width: number; viewport: number }> =>
      contents.executeJavaScriptInIsolatedWorld(1001, [{ code: measureDocument }])
    const { height, width, viewport } = await measure()
    if (failure) throw new Error('Fix the visual before showing it. ' + failure)
    if (height <= 8) throw new Error('Empty visual. Use in-flow content with an intrinsic height.')
    if (width > layout.width + 1) warnings.push('Content overflows the chat width.')
    let image: string | undefined
    if (screenshot) {
      if (height > viewport) warnings.push('The preview shows the first ' + viewport + ' pixels.')
      const captured = Math.min(visualHeight(height), viewport)
      const snapshot = await contents.capturePage({
        x: 0,
        y: 0,
        width: layout.width * scale,
        height: captured * scale,
      })
      if (snapshot.isEmpty()) throw new Error('Could not capture the visual.')
      image = snapshot.resize({ width: layout.width * scale }).toDataURL()
    }
    // A page that asks for 100vh plus its padding will keep growing as its
    // container fits it. Probe tall pages at a second viewport height.
    if (height >= viewport) {
      preview.setContentSize(layout.width * scale, Math.floor((viewport * scale) / 2))
      const smaller = await measure()
      if (height - smaller.height >= viewport * 0.45)
        throw new Error(
          'Let the content set the page height. Remove viewport and percentage heights.',
        )
    }
    return { height: visualHeight(height), warnings, image }
  }
  // Closing a renderer in the middle of a script need not settle the
  // outstanding Chromium promise. Settle the tool call independently.
  const { promise, reject } = Promise.withResolvers<never>()
  const timer = setTimeout(
    () => reject(new Error('The visual took too long to draw. Simplify the HTML.')),
    8000,
  )
  const cancel = () => reject(signal.reason)
  signal.addEventListener('abort', cancel, { once: true })
  try {
    return await Promise.race([draw(), promise])
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    if (!preview.isDestroyed()) preview.destroy()
  }
}

// Re-render just the source, including for a figure scrolled out of view.
// Never copy pixels or private input values from the reader window.
export async function canvasVisual(html: string, paper: Paper, state?: FigureAction[]) {
  const { image, height } = await previewVisual(
    visualSource(html),
    canvasVisualLayout(paper),
    new AbortController().signal,
    'canvas',
    state,
  )
  if (!image) throw new Error('Could not render the visual for this canvas.')
  return { image, height }
}
