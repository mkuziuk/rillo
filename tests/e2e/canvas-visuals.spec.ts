import { readFile } from 'node:fs/promises'
import type { Locator } from '@playwright/test'
import { visualHeight, type Mark } from '../../src/shared/model'
import { test, expect, type ReaderApp } from './app'

async function openChat(r: ReaderApp) {
  await r.pdf()
  await r.button('Ask Codex').click()
  await r.allowSpoilers()
  return (await r.shelf()).books.find((b) => b.title === 'Harbor Almanac')!
}

function drawing(r: ReaderApp, mark: Mark) {
  return r.page.evaluate((m) => window.rillo.getCanvas(m.bookId, m.id, m.canvas!.key), mark)
}

test('adds the first figure to a text note or a bare highlight without changing its anchor', async ({
  reader: r,
}) => {
  const book = await openChat(r)
  await r.button('Bookmark page').click()
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  await r.button('Add page note').click()
  await r.label('Note').fill('Compare the two areas.')
  await r.button('Save').click()
  await r.button('Close navigation').click()
  const line = r.sheet(1).locator('.textLayer span').filter({ hasText: 'windless' }).first()
  await line.click({ button: 'right' })
  await r.button('Highlight purple').click()
  await expect.poll(() => r.marks(book.id)).toHaveLength(3)
  const marks = await r.marks(book.id)
  const note = marks.find((m) => m.type === 'note')!
  const highlight = marks.find((m) => m.type === 'highlight')!
  await r.go(2)
  await r.ask('Just the graph')
  await r.button('Add to canvas').click()
  const choices = r.page.locator('.canvas-choices button')
  await expect(choices).toHaveCount(2)
  await choices.filter({ hasText: 'Compare the two areas.' }).click()
  await expect(r.label('Note page number')).toHaveValue('1')
  await r.button('Save').click()
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
  await r.button('Enlarge visual').click()
  await r.page.locator('.visual-dialog').getByRole('button', { name: 'Add to canvas' }).click()
  await choices.filter({ hasText: 'windless' }).click()
  await expect(r.label('Note page number')).toHaveCount(0)
  await r.button('Save').click()
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
  const saved = await r.marks(book.id)
  expect(saved).toHaveLength(3)
  for (const original of [note, highlight]) {
    const updated = saved.find((m) => m.id === original.id)!
    expect(updated).toMatchObject({ ...original, type: 'note', canvas: { label: 'Graph only' } })
    expect(await drawing(r, updated)).toMatchObject([{ visual: { title: 'Graph only' } }])
  }
})

test('can start a canvas on freshly selected words without first saving a highlight', async ({
  reader: r,
}) => {
  const book = await openChat(r)
  await r.ask('Just the graph')
  const line = r.sheet(1).locator('.textLayer span').filter({ hasText: 'windless' }).first()
  for (const action of ['Cancel', 'Save']) {
    await line.click({ button: 'right' })
    await expect(r.page.locator('.selection-menu')).toBeVisible()
    if (action === 'Save') {
      await r.button('Enlarge visual').click()
      await r.page.locator('.visual-dialog').getByRole('button', { name: 'Add to canvas' }).click()
    } else await r.button('Add to canvas').click()
    await r.page.locator('.canvas-choices button').filter({ hasText: 'windless' }).click()
    await expect(r.button('Interact')).toBeVisible()
    await expect(r.label('Note page number')).toHaveCount(0)
    expect(await r.marks(book.id)).toEqual([])
    if (action === 'Cancel') {
      await r.button('Undo drawing').click()
      await expect(r.button('Save')).toBeDisabled()
    }
    await r.button(action).click()
    await expect(r.page.locator('.note-editor')).toHaveCount(0)
  }
  expect(await r.marks(book.id)).toMatchObject([
    {
      type: 'note',
      page: 1,
      quote: expect.stringContaining('windless'),
      boxes: expect.any(Array),
      canvas: { label: 'Graph only' },
    },
  ])
})

test('offers the passage sent to Codex after the EPUB reflows and reuses its saved note', async ({
  reader: r,
}) => {
  await r.open('Moby Dick')
  const book = (await r.shelf()).books.find((b) => b.title === 'Moby Dick')!
  const paragraph = r.page.locator('.flow-book p').filter({ hasText: 'Call me Ishmael.' }).first()
  const point = await paragraph.evaluate((el) => {
    const box = el.getClientRects()[0]
    return { x: box.x + 25, y: box.y + 13 }
  })
  await r.page.mouse.click(point.x, point.y, { button: 'right' })
  await r.page.locator('.ask-selection').click()
  await r.allowSpoilers()
  await r.ask('Just the graph')
  await r.button('Add to canvas').click()
  const choices = r.page.locator('.canvas-choices button')
  await choices.filter({ hasText: 'Call me Ishmael.' }).click()
  await expect(r.button('Interact')).toBeVisible()
  await expect(r.label('Note page number')).toHaveCount(0)
  await r.button('Save').click()
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
  expect(await r.marks(book.id)).toMatchObject([
    {
      type: 'note',
      quote: expect.stringContaining('Call me Ishmael.'),
      span: expect.any(Object),
      canvas: { label: 'Graph only' },
    },
  ])
  await r.button('Add to canvas').click()
  await expect(choices).toHaveCount(1)
  await expect(choices.first()).toContainText('Graph only')
})

test('finds notes beyond the first group by page and typesets their math', async ({
  reader: r,
}) => {
  const book = await openChat(r)
  await r.ask('Just the graph')
  const formula = 'When is $\\sin \\theta \\approx \\theta$ valid?'
  await r.page.evaluate(
    async ({ bookId, formula }) => {
      const time = Date.now()
      for (let i = 0; i < 30; i++) {
        await window.rillo.putMark({
          id: crypto.randomUUID(),
          bookId,
          created: time + i,
          type: 'note',
          color: 'mint',
          chapter: '',
          quote: '',
          page: i ? 1 : 3,
          note: i ? 'Example ' + i : formula,
        })
      }
    },
    { bookId: book.id, formula },
  )
  await r.restart()
  await r.open(book.title)
  await r.button('Add to canvas').click()
  const choices = r.page.locator('.canvas-choices button')
  await expect(choices.filter({ hasText: 'When is' })).toHaveCount(0)
  await r.button('More canvases').click()
  await expect(choices.locator('.katex')).toBeVisible()
  const search = r.label('Search notes and highlights')
  await search.fill('Absent')
  await expect(r.page.locator('.canvas-choices')).toHaveText('No matching notes')
  await search.fill('when is')
  await expect(choices).toHaveCount(1)
  await expect(choices.locator('.katex')).toBeVisible()
  await search.fill('Page 3')
  await expect(choices).toHaveCount(1)
  await choices.first().click()
  await expect(r.button('Interact')).toBeVisible()
  await expect(r.label('Note page number')).toHaveValue('3')
  await r.button('Save').click()
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
  const notes = await r.marks(book.id)
  expect(notes).toHaveLength(30)
  expect(notes.find((m) => m.canvas)).toMatchObject({ note: formula, page: 3 })
})

test('keeps a transparent visual legible when the canvas and chat have different themes', async ({
  reader: r,
}) => {
  await r.page.emulateMedia({ colorScheme: null })
  await openChat(r)
  await r.size(1024, 720)
  await r.ask('Make the square interactive')
  const chat = r.page.frameLocator('.chat-visual iframe')
  await chat.getByRole('slider').press('ArrowRight')
  await r.button('Reading settings').click()
  await r.button('Night').click()
  await expect(chat.locator('html')).toHaveCSS('color-scheme', 'dark')
  await r.page.getByRole('switch', { name: 'Match book' }).click()
  await r.page.keyboard.press('Escape')
  await expect(chat.locator('html')).toHaveCSS('color-scheme', 'light')
  await r.button('Navigation').click()
  await r.button('Codex').click()
  await expect(chat.locator('output')).toHaveText('16')
  await r.button('Add to canvas').click()
  await r.button('Interact').click()
  const live = r.page.frameLocator('.canvas-live iframe')
  await expect(live.locator('html')).toHaveCSS('color-scheme', 'dark')
  expect(
    await live.locator('html').evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches),
  ).toBe(true)
  const paper = await r.page
    .locator('.canvas-workspace')
    .evaluate((el) => getComputedStyle(el).backgroundColor)
  await expect(r.page.locator('.canvas-live')).toHaveCSS('background-color', paper)
})

test('uses Sepia for the canvas and its visual even when the app is dark', async ({
  reader: r,
}) => {
  // Let embedded documents inherit their frame's color scheme. Playwright
  // otherwise forces light media queries in every frame on the page.
  await r.page.emulateMedia({ colorScheme: null })
  const book = await openChat(r)
  await r.button('Settings').click()
  await r.button('Dark').click()
  await r.button('Close').click()
  await r.button('Reading settings').click()
  await r.button('Sepia').click()
  const paper = await r.button('Sepia').evaluate((el) => getComputedStyle(el).backgroundColor)
  await r.page.keyboard.press('Escape')
  await r.ask('Just the graph')
  await r.button('Add to canvas').click()
  await expect(r.page.locator('.canvas-workspace')).toHaveCSS('background-color', paper)
  await r.button('Interact').click()
  const live = r.page.frameLocator('.canvas-live iframe').locator('html')
  await expect(live).toHaveCSS('color-scheme', 'light')
  expect(await live.evaluate(() => matchMedia('(prefers-color-scheme: light)').matches)).toBe(true)
  expect(await live.evaluate((el) => getComputedStyle(el).getPropertyValue('--background'))).toBe(
    '#f3e7d0',
  )
  await expect(r.page.locator('.canvas-live')).toHaveCSS('background-color', paper)
  await r.button('Done').click()
  await r.button('Save').click()
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
  const [mark] = await r.marks(book.id)
  const [figure] = await drawing(r, mark)
  if (figure.type !== 'image') throw new Error('Expected the graph')
  for (const src of [figure.src, mark.canvas!.preview]) {
    const pixel = await r.page.evaluate(async (source) => {
      const image = new Image()
      image.src = source
      await image.decode()
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.drawImage(image, 0, 0)
      return [...ctx.getImageData(3, 3, 1, 1).data]
    }, src)
    // The preview uses lossy WebP.
    for (const [i, value] of [243, 231, 208, 255].entries())
      expect(Math.abs(pixel[i] - value)).toBeLessThan(5)
  }
})

async function previewColors(locator: Locator) {
  return locator.evaluate(async (el) => {
    const img = el as HTMLImageElement
    await img.decode()
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.drawImage(img, 0, 0, 100, 100)
    // Sample the margin, the figure background and its colored center.
    return [1, 15, 50].map((x) => [...ctx.getImageData(x, 50, 1, 1).data].slice(0, 3))
  })
}

test('redraws an older dark figure on the book paper without editing its highlight', async ({
  reader: r,
}) => {
  await r.pdf()
  const book = (await r.shelf()).books.find((b) => b.title === 'Harbor Almanac')!
  const passage = () =>
    r.sheet(1).locator('.textLayer span').filter({ hasText: 'windless' }).first()
  await passage().click({ button: 'right' })
  await r.button('Highlight purple').click()
  await expect.poll(() => r.marks(book.id)).toHaveLength(1)
  const [highlight] = await r.marks(book.id)
  // 1.15.0 stored a dark still and a flattened preview, with no paper metadata.
  await r.page.evaluate(async (mark) => {
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.fillStyle = '#222220'
    ctx.fillRect(0, 0, 300, 150)
    const src = ctx.canvas.toDataURL()
    const html =
      '<div style="background:var(--background);height:160px"><div style="background:#008000;width:30%;height:100%;margin:auto"></div></div>'
    await window.rillo.putMark({
      ...mark,
      note: 'Area $s^2$',
      canvas: {
        key: crypto.randomUUID(),
        label: 'Area',
        description:
          'Canvas items [x,y,width,height]\\n#1 image [0,0,480,168] interactive visual Area',
        preview: src,
        items: [
          {
            type: 'image',
            src,
            x: 0,
            y: 0,
            width: 480,
            height: 168,
            visual: { title: 'Area', html, height: 168 },
          },
          { type: 'pen', color: 'ink', size: 3, points: [50, 24, 110, 30] },
        ],
      },
    })
  }, highlight)
  const [original] = await r.marks(book.id)
  const items = await drawing(r, original)
  await r.restart()
  await r.open(book.title)
  await r.button('Reading settings').click()
  await r.button('Sepia').click()
  await r.page.keyboard.press('Escape')
  await passage().click()
  const thumbnail = r.page.locator('.note-preview img')
  const sepia = [243, 231, 208]
  await expect
    .poll(async () => {
      const samples = await previewColors(thumbnail)
      return samples.every((rgb, i) =>
        rgb.every((value, c) => Math.abs(value - (i < 2 ? sepia : [0, 128, 0])[c]) < 6),
      )
    })
    .toBe(true)
  const preview = await thumbnail.getAttribute('src')
  await thumbnail.click()
  await expect(r.button('Edit canvas').locator('img')).toHaveAttribute('src', preview!)
  await expect(r.page.locator('iframe')).toHaveCount(0)
  await r.button('Edit canvas').click()
  await expect(r.button('Interact')).toBeVisible()
  await r.button('Cancel').click()
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  const saved = r.button('Read note on page 1').locator('img')
  await expect(saved).toHaveAttribute('src', preview!)
  await r.button('Reading settings').click()
  await r.button('Night').click()
  await r.page.keyboard.press('Escape')
  await expect.poll(async () => (await previewColors(saved))[1][0]).toBeLessThan(30)
  expect(await r.marks(book.id)).toEqual([original])
  expect(await drawing(r, original)).toEqual(items)
})

test('renders media queries in stills using the paper, independent of the OS', async ({
  reader: r,
}) => {
  const colors = await r.page.evaluate(async () => {
    const result = []
    for (const paper of ['night', 'cream'] as const) {
      const { image } = await window.rillo.canvasVisual(
        `<style>
          body { background: white; height: 80px }
          @media (prefers-color-scheme: dark) { body { background: black } }
        </style>`,
        paper,
      )
      const img = new Image()
      img.src = image
      await img.decode()
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.drawImage(img, 0, 0)
      result.push(ctx.getImageData(3, 3, 1, 1).data[0])
    }
    return result
  })
  expect(colors).toEqual([0, 255])
})

test('keeps an independent interactive copy with the drawing after the chat is deleted', async ({
  reader: r,
}) => {
  const book = await openChat(r)
  await r.ask('Make the square interactive')
  const chat = r.page.frameLocator('.chat-visual iframe')
  await chat.getByRole('slider').press('ArrowRight')
  await expect(chat.locator('output')).toHaveText('16')
  await r.button('Add to canvas').click()
  const board = r.page.locator('.drawing-board')
  await expect(r.label('Note page number')).toHaveValue('1')
  await expect(r.button('Save')).toBeEnabled()
  await r.button('Undo drawing').click()
  await expect(r.button('Save')).toBeDisabled()
  await expect(r.button('Interact')).toHaveCount(0)
  await r.button('Redo drawing').click()
  await r.button('Interact').click()
  const live = r.page.frameLocator('.canvas-live iframe')
  await expect(live.locator('output')).toHaveText('9')
  await expect(r.page.locator('.canvas-live iframe')).toHaveAttribute('sandbox', 'allow-scripts')
  const slider = live.getByRole('slider')
  await slider.press('ArrowRight')
  await slider.press('ArrowRight')
  await expect(live.locator('output')).toHaveText('25')
  await expect(chat.locator('output')).toHaveText('16')
  const figure = r.page.locator('.canvas-live')
  const height = () => figure.evaluate((node) => node.clientHeight)
  const root = live.locator('html')
  const measured = async () =>
    visualHeight(await root.evaluate((node) => Math.ceil(node.getBoundingClientRect().height)))
  // The frame can accept input before its first resize reaches the canvas.
  const width = await figure.evaluate((node) => node.clientWidth)
  await expect.poll(() => root.evaluate(() => innerWidth)).toBe(width)
  const before = await measured()
  await expect.poll(height).toBe(before)
  await live.getByRole('button', { name: 'Explain' }).press('Enter')
  await expect(live.locator('math')).toBeVisible()
  await expect(live.locator('p')).toHaveCSS('height', '120px')
  const revealed = await measured()
  expect(revealed).toBeGreaterThan(before + 95)
  await expect.poll(height).toBe(revealed)
  // Escape removes the frame, so finish the keypress through the page.
  await slider.focus()
  await expect(slider).toBeFocused()
  await r.page.keyboard.press('Escape')
  await expect(board).toBeFocused()
  await expect(r.page.locator('.canvas-live')).toHaveCount(0)
  await board.press('Shift+ArrowRight')
  await board.press('Enter')
  await expect(live.locator('output')).toHaveText('25')
  await expect(live.locator('math')).toBeVisible()
  await slider.press('ArrowRight')
  await expect(live.locator('output')).toHaveText('36')
  await r.button('Done').click()
  await expect(r.button('Interact')).toBeVisible()
  await r.button('Pen').click()
  await board.click({ position: { x: 120, y: 135 } })
  await r.button('Cancel').click()
  await expect(r.button('Discard changes')).toBeVisible()
  await r.page.locator('.confirm .toned').click()
  await r.button('Save').click()
  await expect(board).toHaveCount(0)
  const [mark] = await r.marks(book.id)
  expect(mark.canvas).toMatchObject({
    label: 'Area of a square',
    preview: expect.stringMatching(/^data:image/),
  })
  // The reply had access to all five pages. The pen stroke only used page one.
  expect(mark.canvas?.origins).toMatchObject([
    { items: [0], sources: [{ page: 5 }] },
    { items: [1], sources: [{ page: 1 }] },
  ])
  expect(mark.canvas?.items).toBeUndefined()
  expect(JSON.stringify(mark)).not.toContain('slider.oninput')
  expect(await drawing(r, mark)).toMatchObject([
    {
      type: 'image',
      src: expect.stringMatching(/^data:image/),
      visual: {
        title: 'Area of a square',
        html: expect.stringContaining('slider.oninput'),
        state: [
          ['range', expect.any(Array), 5],
          ['click', expect.any(Array), 0.5, 0.5],
          ['range', expect.any(Array), 6],
        ],
      },
    },
    { type: 'pen' },
  ])
  await r.button('Chat history').click()
  await r.button('Delete chat').click()
  await r.button('Delete').click()
  await expect(r.page.locator('.chat-welcome')).toBeVisible()
  await r.button('Close chat').click()
  await r.restart()
  await r.open(book.title)
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  const dest = r.path('notes.md')
  await r.saveTo(dest)
  await r.button('Export').click()
  await expect.poll(() => readFile(dest, 'utf8').catch(() => '')).toContain('![Canvas](data:image/')
  expect(await readFile(dest, 'utf8')).not.toContain('slider.oninput')
  await r.button('Read note on page 1').click()
  await expect(r.button('Edit canvas').locator('img')).toBeVisible()
  await expect(r.page.locator('iframe')).toHaveCount(0)
  await r.button('Edit canvas').click()
  await r.button('Interact').click()
  const reopened = r.page.frameLocator('.canvas-live iframe')
  await expect(reopened.locator('output')).toHaveText('36')
  await expect(reopened.locator('math')).toBeVisible()
  await reopened.getByRole('slider').press('ArrowRight')
  await expect(reopened.locator('output')).toHaveText('49')
})

test('enables note mode changes when the new figure is ready', async ({ reader: r }) => {
  const book = await openChat(r)
  await r.ask('Make the square interactive')
  // Hold the still at the last step of insertion, even on a fast renderer.
  const release = await r.page.evaluateHandle(() => {
    const decode = HTMLImageElement.prototype.decode
    const gate = Promise.withResolvers<void>()
    HTMLImageElement.prototype.decode = async function () {
      HTMLImageElement.prototype.decode = decode
      await decode.call(this)
      await gate.promise
    }
    return gate.resolve
  })
  await r.button('Add to canvas').click()
  await expect(r.button('Edit')).toBeDisabled()
  await expect(r.button('Read')).toBeDisabled()
  await release.evaluate((resume) => resume())
  await expect(r.button('Read')).toBeEnabled()
  await r.button('Edit').click()
  await r.label('Note').fill('Compare areas')
  await r.button('Save').click()
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
  expect(await r.marks(book.id)).toMatchObject([
    { note: 'Compare areas', canvas: { label: 'Area of a square' } },
  ])
})

test('places a visual from the enlarged reply beside existing artwork without moving the note', async ({
  reader: r,
}) => {
  const book = await openChat(r)
  await r.ask('Just the graph')
  await r.button('Add to canvas').click()
  await expect(r.button('Save')).toBeEnabled()
  await r.button('Edit').click()
  await r.label('Note').fill('Compare the two figures.')
  await r.button('Save').click()
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
  const [first] = await r.marks(book.id)
  const [graph] = await drawing(r, first)
  await r.go(2)
  await r.ask('Make the square interactive')
  const answer = r.page.locator('.chat-visual').last()
  // Rendering a high-resolution canvas still must not change later chat preview sizes.
  const preview = (await r.audit()).findLast((e) => e.type === 'result' && e.hasImage)
  expect(JSON.parse(preview.text)).toMatchObject({
    width: await answer.locator('iframe').evaluate((node) => node.clientWidth),
    height: await answer.locator('iframe').evaluate((node) => node.clientHeight),
  })
  await answer.getByRole('button', { name: 'Enlarge visual' }).click()
  const modal = r.page.locator('.visual-dialog')
  await modal.getByRole('button', { name: 'Add to canvas' }).click()
  await expect(r.button('New canvas on p. 2')).toBeVisible()
  await r.button('Graph only Page 1').click()
  await expect(modal).toHaveCount(0)
  await expect(r.label('Note page number')).toHaveValue('1')
  await expect(r.button('Save')).toBeEnabled()
  await expect(r.button('Interact')).toHaveAttribute('aria-description', 'Area of a square')
  await r.button('Undo drawing').click()
  await expect(r.button('Interact')).toHaveAttribute('aria-description', 'Graph only')
  await r.button('Redo drawing').click()
  await r.button('Interact').click()
  await r.page.getByRole('menuitem', { name: 'Graph only' }).click()
  await expect(r.page.frameLocator('.canvas-live iframe').locator('circle')).toBeVisible()
  await r.button('Done').click()
  await r.button('Save').click()
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
  const marks = await r.marks(book.id)
  expect(marks).toMatchObject([{ id: first.id, page: 1, note: first.note }])
  const items = await drawing(r, marks[0])
  expect(items).toMatchObject([graph, { type: 'image', visual: { title: 'Area of a square' } }])
  const [a, b] = items
  if (a.type !== 'image' || b.type !== 'image') throw new Error('Expected two images')
  expect(
    a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y,
  ).toBe(true)
  await answer.getByRole('button', { name: 'Add to canvas' }).click()
  await r.button('New canvas on p. 2').click()
  await expect(r.label('Note page number')).toHaveValue('2')
  await expect(r.button('Save')).toBeEnabled()
  await r.button('Cancel').click()
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
  expect(await r.marks(book.id)).toEqual(marks)
})

test('Codex can put the first visual on an explicitly attached highlight in place', async ({
  reader: r,
}) => {
  const book = await openChat(r)
  const text = r.sheet(1).locator('.textLayer span').filter({ hasText: 'windless' }).first()
  await text.click({ button: 'right' })
  await r.button('Highlight purple').click()
  await expect.poll(() => r.marks(book.id)).toHaveLength(1)
  const [original] = await r.marks(book.id)
  await text.click()
  await r.page.locator('.ask-selection').click()
  await r.button('Full access').click()
  await r.ask('Show a dial and add it to the same canvas')
  const saved = await r.marks(book.id)
  expect(saved).toMatchObject([{ ...original, type: 'note', canvas: { label: 'Dial' } }])
  expect(await drawing(r, saved[0])).toMatchObject([{ visual: { title: 'Dial' } }])
  await r.button('Add to canvas').click()
  const choices = r.page.locator('.canvas-choices button')
  await expect(choices).toHaveCount(1)
  await expect(choices.first()).toContainText('From question')
})

test('Codex can save a published visual from this conversation with the existing note tools', async ({
  reader: r,
}) => {
  const book = await openChat(r)
  await r.ask('Just the graph')
  await r.button('Full access').click()
  await r.ask('Save that graph to a canvas')
  const [first] = await r.marks(book.id)
  expect(await drawing(r, first)).toMatchObject([
    { type: 'image', x: 80, y: 120, width: 340, visual: { title: 'Graph only' } },
  ])
  await r.ask('Show a dial and add it to the same canvas')
  const [changed] = await r.marks(book.id)
  expect(changed.id).toBe(first.id)
  expect(await drawing(r, changed)).toMatchObject([
    { visual: { title: 'Graph only' } },
    { type: 'image', x: 460, y: 120, visual: { title: 'Dial' } },
  ])
  const audit = JSON.stringify(await r.audit())
  expect(audit).toContain('interactive visual Graph only')
  expect(audit).not.toContain('<svg')
  expect(audit).not.toContain('<input')
  await r.button('New chat').click()
  await r.ask('Save that graph to a canvas')
  expect((await r.audit()).at(-1)).toMatchObject({
    success: false,
    text: expect.stringContaining('recent conversation'),
  })
  expect(await r.marks(book.id)).toEqual([changed])
})

test('can try a streaming visual in a compact note and cancel without stopping the answer', async ({
  reader: r,
}) => {
  const book = await openChat(r)
  await r.label('Question for Codex').fill('Hold after the visual')
  await r.button('Send question').click()
  await r.button('Add to canvas').click()
  await expect(r.button('Save')).toBeEnabled()
  await r.size(760, 540)
  for (let i = 0; i < 5; i++) await r.page.keyboard.press('Control+=')
  await expect.poll(() => r.page.evaluate(() => innerWidth)).toBe(Math.round(760 / 1.5))
  await expect(r.button('Interact')).toBeInViewport({ ratio: 1 })
  await r.button('Interact').click()
  const frame = r.page.frameLocator('.canvas-live iframe')
  await frame.getByRole('slider').press('ArrowRight')
  await expect(frame.locator('output')).toHaveText('16')
  await expect(r.button('Done')).toBeInViewport({ ratio: 1 })
  await r.button('Done').click()
  await r.button('Cancel').click()
  await r.button('Discard changes').click()
  await r.button('Stop answer').click()
  await expect(r.page.locator('.chat-answer')).toContainText('Partial reply')
  expect(await r.marks(book.id)).toEqual([])
})

test('leaves the book unchanged if an older visual cannot produce a still', async ({
  reader: r,
}) => {
  const book = await openChat(r)
  await r.ask('Just the graph')
  await r.page.evaluate(async (bookId) => {
    const [chat] = await window.rillo.chats(bookId)
    await window.rillo.saveMessage({
      id: crypto.randomUUID(),
      time: Date.now(),
      chatId: chat.id,
      bookId,
      role: 'assistant',
      text: '',
      visuals: [{ title: 'Empty chart', height: 160, html: '<div hidden>Empty</div>' }],
    })
  }, book.id)
  await r.restart()
  await r.open(book.title)
  await r.button('Add to canvas').last().click()
  await expect(r.page.locator('.canvas-feedback')).toContainText('Empty visual')
  await expect(r.button('Save')).toBeDisabled()
  await expect(r.button('Edit')).toBeEnabled()
  await r.button('Cancel').click()
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
  const line = r.sheet(1).locator('.textLayer span').filter({ hasText: 'windless' }).first()
  await line.click({ button: 'right' })
  await r.button('Add to canvas').last().click()
  await r.page.locator('.canvas-choices button').filter({ hasText: 'windless' }).click()
  await expect(r.page.locator('.canvas-feedback')).toContainText('Empty visual')
  await expect(r.button('Save')).toBeDisabled()
  await r.button('Cancel').click()
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
  expect(await r.marks(book.id)).toEqual([])
  expect(await r.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
})
