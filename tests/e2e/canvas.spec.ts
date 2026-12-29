import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test, expect, type ReaderApp } from './app'
import type { Mark } from '../../src/shared/model'

const board = (r: ReaderApp) => r.page.locator('.drawing-board')
async function startNote(r: ReaderApp) {
  await r.pdf()
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  await r.button('Add canvas note').click()
  // The dialog translates and scales on entry. A box measured mid-animation
  // can put the pointer several pixels away from the ink we later sample.
  await r.page.locator('.note-editor').evaluate(async (dialog) => {
    await Promise.all(dialog.getAnimations().map((animation) => animation.finished))
  })
  await board(r).hover()
  return (await r.shelf()).books.find((b) => b.title === 'Harbor Almanac')!
}
async function art(r: ReaderApp, mark: Mark) {
  return r.page.evaluate(({ book, id, key }) => window.rillo.getCanvas(book, id, key), {
    book: mark.bookId,
    id: mark.id,
    key: mark.canvas!.key,
  })
}
async function drag(r: ReaderApp, x: number, y: number, u: number, v: number) {
  const b = (await board(r).boundingBox())!
  const mouse = r.page.mouse
  await mouse.move(b.x + x, b.y + y)
  await mouse.down()
  await mouse.move(b.x + u, b.y + v, { steps: 10 })
  await mouse.up()
}
function pixelsAt(r: ReaderApp, ...points: [number, number][]) {
  return board(r).evaluate((el, points) => {
    const c = el as HTMLCanvasElement
    const ctx = c.getContext('2d')!
    const ratio = c.width / c.clientWidth
    return points.map(([x, y]) => [...ctx.getImageData(x * ratio, y * ratio, 1, 1).data])
  }, points)
}
async function picture(r: ReaderApp, how: 'drop' | 'paste', target = '.drawing-board') {
  await r.page.locator(target).evaluate(async (el, method) => {
    const canvas = document.createElement('canvas')
    canvas.width = 240
    canvas.height = 140
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, 240, 140)
    ctx.fillStyle = '#374ef2'
    ctx.fillRect(40, 0, 200, 100)
    ctx.fillStyle = '#fff'
    ctx.font = '20px sans-serif'
    ctx.fillText('Harbor', 50, 60)
    ctx.clearRect(0, 80, 40, 20)
    ctx.clearRect(140, 80, 20, 20)
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!)))
    const transfer = new DataTransfer()
    transfer.items.add(new File([blob], 'Harbor.png', { type: 'image/png' }))
    const init = { bubbles: true, cancelable: true }
    const b = el.getBoundingClientRect()
    if (method === 'paste')
      el.dispatchEvent(new ClipboardEvent('paste', { ...init, clipboardData: transfer }))
    else {
      const point = { ...init, clientX: b.x + 180, clientY: b.y + 160, dataTransfer: transfer }
      el.dispatchEvent(new DragEvent('dragover', point))
      el.dispatchEvent(new DragEvent('drop', point))
    }
  }, how)
}

test('keeps self-crossings and separate highlighter passes even while drawing and after restart', async ({
  reader: r,
}) => {
  const book = await startNote(r)
  const b = (await board(r).boundingBox())!
  const mouse = r.page.mouse
  const x = b.width / 2,
    y = b.height / 2
  const move = (dx: number, dy = 0) => mouse.move(b.x + x + dx, b.y + y + dy)
  // Sample the single pass, its self-intersection, the overlap and the extension.
  const samples = () => pixelsAt(r, [x - 130, y], [x - 70, y], [x, y], [x + 120, y])
  await board(r).press('h')
  await move(-180)
  await mouse.down()
  await move(40)
  await move(40, -80)
  await move(-70, -80)
  await move(-70, 80)
  await expect.poll(async () => (await pixelsAt(r, [x - 70, y + 50]))[0][3]).toBeGreaterThan(0)
  const [single] = await samples()
  expect(single[3]).toBeGreaterThan(90)
  expect(single[3]).toBeLessThan(128)
  const first = [single, single, single, [0, 0, 0, 0]]
  await expect.poll(samples).toEqual(first)
  await mouse.up()
  await r.button('Stroke thickness').click()
  await r.button('36 px').click()
  await move(-20)
  await mouse.down()
  await move(180)
  const both = [single, single, single, single]
  await expect.poll(samples).toEqual(both)
  await mouse.up()
  await expect.poll(samples).toEqual(both)
  await r.button('Undo drawing').click()
  await expect.poll(samples).toEqual(first)
  await r.button('Redo drawing').click()
  await expect.poll(samples).toEqual(both)
  await r.button('Save').click()
  await expect(r.button('Read note on page 1')).toBeVisible()
  await r.restart()
  const [mark] = await r.marks(book.id)
  expect(await art(r, mark)).toMatchObject([
    { type: 'highlighter', color: 'yellow', size: 24 },
    { type: 'highlighter', color: 'yellow', size: 36 },
  ])
  await r.open(book.title)
  await r.button('Read note on page 1').click()
  await r.button('Edit canvas').click()
  await expect.poll(samples).toEqual(both)
  await board(r).click({ position: { x: x + 120, y } })
  await r.button('Ink color').click()
  await r.button('Use blue').click()
  const edited = await samples()
  expect(edited[0]).toEqual(single)
  expect(edited[2][3]).toBeGreaterThan(single[3])
  expect(edited[3]).not.toEqual(single)
  await board(r).press('Delete')
  await expect.poll(samples).toEqual(first)
})

test('keeps the mix of two highlighter colors on a picture when retracing one color', async ({
  reader: r,
}) => {
  await startNote(r)
  const x = 180,
    y = 180
  const sample = () => pixelsAt(r, [x - 50, y], [x, y], [x + 30, y])
  // A highlight hidden behind the dropped image must not block a fresh pass.
  await board(r).press('h')
  await drag(r, x - 65, y, x + 40, y)
  await picture(r, 'drop')
  await expect(r.button('Select and move')).toHaveAttribute('aria-pressed', 'true')
  // Trim the transparent cutout from the left margin. Stretching the whole
  // image into the crop when testing coverage would leave a hole at x - 50.
  await drag(r, 54, 160, 94, 160)
  await expect.poll(async () => (await pixelsAt(r, [84, 140]))[0][3]).toBe(0)
  const original = await sample()
  await board(r).press('h')
  await drag(r, x - 80, y, x + 80, y)
  const yellow = await sample()
  expect(yellow[0]).not.toEqual(original[0])
  // The cutout inside the crop still shows the first pass through the image.
  expect(original[2][3]).toBeGreaterThan(90)
  expect(original[2][3]).toBeLessThan(128)
  expect(yellow[2]).toEqual(original[2])
  await r.button('Ink color').click()
  await r.button('Use blue').click()
  await drag(r, x, y - 45, x, y + 45)
  const mixed = await sample()
  expect(mixed[0]).toEqual(yellow[0])
  expect(mixed[1]).not.toEqual(yellow[1])
  await r.button('Ink color').click()
  await r.button('Use yellow').click()
  await board(r).click({ position: { x, y } })
  expect(await sample()).toEqual(mixed)
  await drag(r, x - 60, y, x + 100, y)
  expect(await sample()).toEqual(mixed)
  // Repeated color changes reuse cached coverage. An opaque picture
  // inserted afterwards must clear it for a fresh pass.
  for (let i = 0; i < 16; i++) {
    await r.button('Ink color').click()
    await r.button(i % 2 ? 'Use yellow' : 'Use blue').click()
    await board(r).click({ position: { x, y } })
  }
  expect(await sample()).toEqual(mixed)
  await picture(r, 'drop')
  await expect(r.button('Select and move')).toHaveAttribute('aria-pressed', 'true')
  await board(r).press('h')
  await drag(r, x - 80, y, x + 80, y)
  expect(await sample()).toEqual(yellow)
})

test('remembers each tool width per book and changes selected strokes in one undo step', async ({
  reader: r,
}) => {
  const book = await startNote(r)
  const setWidth = async (value: number, button = 'Stroke thickness') => {
    await r.button(button).click()
    await r.button(value + ' px').click()
  }
  await setWidth(1)
  await expect(r.button('Save')).toBeDisabled()
  await expect(r.button('Undo drawing')).toBeDisabled()
  await drag(r, 120, 160, 320, 160)
  await r.button('Highlighter').click()
  await setWidth(36)
  await drag(r, 120, 220, 320, 220)
  await r.button('Line').click()
  await setWidth(2)
  await drag(r, 120, 280, 320, 280)
  await r.button('Arrow').click()
  await setWidth(5)
  await drag(r, 120, 340, 320, 340)
  await r.button('Pen').click()
  await drag(r, 120, 400, 320, 400)
  await r.button('Eraser').click()
  await setWidth(4, 'Eraser size')
  await board(r).click({ position: { x: 205, y: 413 } })
  await setWidth(36, 'Eraser size')
  await board(r).click({ position: { x: 205, y: 413 } })
  await r.button('Undo drawing').click()
  await r.button('Select and move').click()
  await expect(r.button('Stroke thickness')).toBeDisabled()
  await board(r).click({ position: { x: 200, y: 160 } })
  await r.button('Stroke thickness').click()
  const slider = r.page.getByRole('slider', { name: 'Pen thickness' })
  await expect(slider).toHaveValue('1')
  const box = (await slider.boundingBox())!
  const y = box.y + box.height / 2
  await r.page.mouse.move(box.x + 10, y)
  await r.page.mouse.down()
  await r.page.mouse.move(box.x + box.width * 0.8, y, { steps: 10 })
  await r.page.mouse.up()
  expect(Number(await slider.inputValue())).toBeGreaterThan(10)
  await r.button('Stroke thickness').click()
  await r.button('Undo drawing').click()
  await board(r).click({ position: { x: 200, y: 280 } })
  await setWidth(8)
  await r.button('Save').click()
  await expect(r.button('Read note on page 1')).toBeVisible()
  await r.restart()
  const [saved] = await r.marks(book.id)
  expect(await art(r, saved)).toMatchObject([
    { type: 'pen', size: 1 },
    { type: 'highlighter', size: 36 },
    { type: 'line', size: 8 },
    { type: 'arrow', size: 5 },
    { type: 'pen', size: 1 },
  ])
  const books = (await r.shelf()).books
  expect(books.find((b) => b.id === book.id)?.canvasWidths).toEqual({
    pen: 1,
    highlighter: 36,
    line: 2,
    arrow: 5,
    eraser: 36,
  })
  expect(books.filter((b) => b.id !== book.id).every((b) => !b.canvasWidths)).toBe(true)
  await r.open(book.title)
  await r.button('Add canvas note').click()
  await r.button('Stroke thickness').click()
  await expect(r.button('1 px')).toHaveAttribute('aria-pressed', 'true')
  await r.button('1 px').click()
  await r.button('Highlighter').click()
  await r.button('Stroke thickness').click()
  await expect(r.button('36 px')).toHaveAttribute('aria-pressed', 'true')
})

test('draws, drags and edits a mixed note, exports it and reopens its objects after a restart', async ({
  reader: r,
}) => {
  const book = await startNote(r)
  await expect(r.button('Save')).toBeDisabled()
  await expect(r.button('Pen')).toHaveAttribute('aria-pressed', 'true')
  await drag(r, 90, 120, 190, 218)
  await r.button('Highlighter').click()
  await r.page.keyboard.down('Shift')
  await drag(r, 110, 310, 284, 311)
  await r.page.keyboard.up('Shift')
  await r.button('Eraser').click()
  await board(r).click({ position: { x: 140, y: 169 } })
  await r.button('Undo drawing').click()
  await r.button('Redo drawing').click()
  await board(r).press('Control+z')
  await r.button('Text box').click()
  await board(r).click({ position: { x: 430, y: 132 } })
  const text = r.label('Canvas text')
  await text.fill('Water level')
  await text.press('Enter')
  await drag(r, 451, 144, 560, 264)
  await board(r).dblclick({ position: { x: 562, y: 264 } })
  await text.fill('Tide height')
  await text.press('Enter')
  await r.button('Ink color').click()
  await r.button('Use green').click()
  await r.label('Note page number').fill('3')
  await r.button('Edit').click()
  await r.label('Note').fill('A **tidal** chart.')
  await r.button('Read').click()
  await expect(r.page.locator('.read-canvas img')).toBeVisible()
  await expect(r.page.locator('.note-reading strong')).toHaveText('tidal')
  await r.button('Save').click()
  await expect(r.button('Read note on page 3').locator('img')).toBeVisible()
  const [mark] = await r.marks(book.id)
  expect(mark).toMatchObject({
    page: 3,
    type: 'note',
    note: 'A **tidal** chart.',
    canvas: { label: 'Tide height' },
  })
  expect(mark.canvas?.items).toBeUndefined()
  const items = await art(r, mark)
  expect(items).toMatchObject([
    { type: 'pen' },
    { type: 'highlighter' },
    { type: 'text', text: 'Tide height', color: 'green' },
  ])
  if (items[1].type === 'highlighter') expect(items[1].points).toHaveLength(4)
  if (items[2].type === 'text') expect(items[2].x).toBeGreaterThan(480)
  const dest = r.path('notes.md')
  await r.saveTo(dest)
  await r.button('Export').click()
  await expect
    .poll(async () =>
      (await readFile(dest, 'utf8').catch(() => '')).includes('![Canvas](data:image/webp;base64,'),
    )
    .toBe(true)
  await r.restart()
  await r.open(book.title)
  await r.button('Read note on page 3').click()
  await r.button('Edit canvas').click()
  await expect(board(r)).toBeVisible()
  await r.button('Zoom canvas in').click()
  await r.button('Fit drawing').click()
  await r.button('Delete note').click()
  await r.button('Undo').click()
  await expect(r.button('Read note on page 3')).toBeVisible()
  expect(await art(r, mark)).toEqual(items)
})

test('dragging on blank paper selects all the artwork without moving the view or adding history', async ({
  reader: r,
}) => {
  await startNote(r)
  const canvas = board(r)
  await canvas.press('l')
  await drag(r, 130, 180, 230, 180)
  await canvas.press('t')
  await canvas.click({ position: { x: 150, y: 120 } })
  await r.label('Canvas text').fill('x + 1')
  await r.label('Canvas text').press('Enter')
  await canvas.press('v')
  await drag(r, 100, 100, 260, 210)
  const hint = r.page.locator('.canvas-hint')
  await expect(hint).toContainText('2 selected')
  const b = (await canvas.boundingBox())!
  const grid = await canvas.evaluate((el) => el.style.backgroundPosition)
  const mouse = r.page.mouse
  await mouse.move(b.x + 185, b.y + 165)
  await mouse.down()
  await mouse.move(b.x + 335, b.y + 245)
  const line = async () => (await pixelsAt(r, [180, 180], [330, 260])).map((p) => p[3] > 0)
  await expect.poll(line).toEqual([false, true])
  await expect(canvas).toHaveCSS('background-position', grid)
  await r.page.keyboard.press('Escape')
  await mouse.up()
  await expect.poll(line).toEqual([true, false])
  await expect(hint).toContainText('2 selected')
  await canvas.press('Escape')
  await expect(hint).toHaveCount(0)
  await canvas.press('r')
  await drag(r, 100, 95, 250, 162)
  await expect(hint).toContainText('Double-click to edit')
  await canvas.dblclick({ position: { x: 158, y: 132 } })
  await expect(r.label('Canvas text')).toHaveValue('x + 1')
  await r.label('Canvas text').press('Escape')
  await r.button('Undo drawing').click()
  await r.button('Undo drawing').click()
  await expect(r.button('Undo drawing')).toBeDisabled()
  await expect.poll(line).toEqual([false, false])
})

test('a rectangle moves and scales every kind of artwork together and keeps it editable after restart', async ({
  reader: r,
}) => {
  const book = await startNote(r)
  const canvas = board(r)
  const b = (await canvas.boundingBox())!
  const x = b.width / 2,
    y = b.height / 2
  await r.button('Plot function').click()
  await r.button('Plot').click()
  await picture(r, 'drop')
  await expect(r.page.locator('.canvas-hint')).toContainText('crop')
  await drag(r, 54, 160, 94, 160)
  await drag(r, 180, 160, x - 60, y)
  await canvas.press('p')
  await drag(r, x - 80, y - 10, x, y - 20)
  await canvas.press('h')
  await drag(r, x - 50, y + 40, x + 20, y + 40)
  await canvas.press('l')
  await drag(r, x - 100, y + 100, x + 100, y + 100)
  await canvas.press('a')
  await drag(r, x + 100, y + 100, x + 120, y - 80)
  await canvas.press('t')
  await canvas.click({ position: { x: x + 70, y: y - 35 } })
  await r.label('Canvas text').fill('Δx')
  await r.label('Canvas text').press('Enter')
  // This pen dot is well outside the plot.
  await canvas.press('p')
  await canvas.click({ position: { x: x - 335, y: y + 100 } })
  await r.button('Rectangle selection').click()
  await drag(r, x + 240, y + 165, x - 240, y - 165)
  const hint = r.page.locator('.canvas-hint')
  await expect(hint).toContainText('7 selected')
  await expect(r.button('Stroke thickness')).toBeDisabled()
  await drag(r, x, y, x + 30, y + 20)
  await canvas.press('Shift+ArrowRight')
  // The plot supplies the outside bounds. Its 440 × 290 frame has one
  // round handle six screen pixels beyond its lower right corner.
  const right = x + 220 + 40 + 6,
    bottom = y + 145 + 20 + 6
  await r.page.mouse.move(b.x + right, b.y + bottom)
  await expect(canvas).toHaveCSS('cursor', 'nwse-resize')
  await drag(r, right, bottom, right - 88, bottom - 58)
  await expect(hint).toContainText('7 selected')
  await canvas.press('Delete')
  await expect.poll(async () => (await pixelsAt(r, [x, y]))[0][3]).toBe(0)
  await r.button('Undo drawing').click()
  await expect.poll(async () => (await pixelsAt(r, [x, y]))[0][3]).toBeGreaterThan(0)
  await r.button('Undo drawing').click()
  await r.button('Redo drawing').click()
  await r.button('Save').click()
  await expect(canvas).toHaveCount(0)
  await r.restart()
  const [mark] = await r.marks(book.id)
  const items = await art(r, mark)
  expect(items).toMatchObject([
    { type: 'plot', x: 300, y: 145, width: 352, height: 232, expression: 'sin(x)' },
    { type: 'image', width: 160, height: 112, crop: { left: 40 / 240, right: 1 } },
    { type: 'pen', size: 2.6 },
    { type: 'highlighter', size: 19.2 },
    { type: 'line', size: 2.4 },
    { type: 'arrow', size: 2.4 },
    { type: 'text', text: 'Δx', size: 19.2 },
    { type: 'pen', size: 3.2 },
  ])
  const [, image, pen, , line, arrow, label, outside] = items
  if (
    image.type !== 'image' ||
    label.type !== 'text' ||
    !('points' in pen) ||
    !('points' in line) ||
    !('points' in arrow) ||
    !('points' in outside)
  )
    throw Error('Expected editable canvas items')
  expect(line.points.slice(2)).toEqual(arrow.points.slice(0, 2))
  expect(line.points[2] - line.points[0]).toBeCloseTo(160)
  expect(arrow.points[1] - arrow.points[3]).toBeCloseTo(144)
  expect(Math.abs(pen.points[0] - image.x - 48)).toBeLessThan(1)
  expect(Math.abs(label.x - line.points[0] - 136)).toBeLessThan(1)
  expect(Math.abs(outside.points[0] - 145)).toBeLessThan(1)
  await r.open(book.title)
  await r.button('Read note on page 1').click()
  await r.button('Edit canvas').click()
  await expect(r.button('Select and move')).toHaveAttribute('aria-pressed', 'true')
  await expect(r.page.locator('.canvas-hint')).toHaveCount(0)
})

test('a lasso over a picture excludes a notch, works at zoom and cancels without changing history', async ({
  reader: r,
}) => {
  const book = await startNote(r)
  const canvas = board(r)
  const b = (await canvas.boundingBox())!
  const mouse = r.page.mouse
  const move = (x: number, y: number) => mouse.move(b.x + x, b.y + y)
  await canvas.press('-')
  await r.page.keyboard.down('Space')
  await drag(r, 325, 280, 350, 300)
  await r.page.keyboard.up('Space')
  await picture(r, 'drop')
  await expect(r.page.locator('.canvas-hint')).toContainText('crop')
  await canvas.press('p')
  for (const [x, y] of [
    [110, 130],
    [230, 130],
    [110, 190],
    [230, 190],
  ])
    await canvas.click({ position: { x, y } })
  await canvas.press('f')
  await expect(r.button('Lasso selection')).toHaveAttribute('aria-pressed', 'true')
  await move(90, 110)
  await mouse.down()
  await move(270, 110)
  await move(270, 155)
  await move(175, 155)
  await move(175, 210)
  await move(90, 210)
  const outline = r.page.locator('.canvas-outline')
  await expect(outline).toBeVisible()
  await mouse.up()
  await expect(outline).toHaveCount(0)
  const hint = r.page.locator('.canvas-hint')
  await expect(hint).toContainText('3 selected')
  // Drag from the empty space between the three selected dots.
  await move(168, 160)
  await mouse.down()
  await move(390, 240)
  await r.page.keyboard.press('Escape')
  await mouse.up()
  await expect(hint).toContainText('3 selected')
  await drag(r, 168, 160, 388, 210)
  await canvas.press('r')
  await move(70, 90)
  await mouse.down()
  await move(520, 285)
  await expect(outline).toBeVisible()
  await r.page.keyboard.press('Escape')
  await mouse.up()
  await expect(outline).toHaveCount(0)
  await r.button('Undo drawing').click()
  await expect.poll(async () => (await pixelsAt(r, [330, 180]))[0][3]).toBe(0)
  await r.button('Redo drawing').click()
  await expect.poll(async () => (await pixelsAt(r, [330, 180]))[0][3]).toBeGreaterThan(0)
  await r.button('Save').click()
  await expect(canvas).toHaveCount(0)
  const [mark] = await r.marks(book.id)
  const [image, ...dots] = await art(r, mark)
  if (image.type !== 'image') throw Error('Expected an image')
  expect(image).toMatchObject({ width: 240, height: 140 })
  const outside = dots[3]
  if (outside.type !== 'pen') throw Error('Expected the excluded dot')
  // The drop event rounds the image's client coordinates to whole pixels.
  expect(Math.abs(outside.points[0] - image.x - 180)).toBeLessThan(1.3)
  expect(Math.abs(outside.points[1] - image.y - 106)).toBeLessThan(1.3)
  const anchors = dots.map((dot) => {
    if (dot.type !== 'pen') throw Error('Expected pen dots')
    return dot.points.map((n, i) => Math.round(n - outside.points[i]))
  })
  expect(anchors).toEqual([
    [120, -12],
    [264, -12],
    [120, 60],
    [0, 0],
  ])
})

test('draws straight lines and arrows, snaps live with Shift and leaves no accidental dots', async ({
  reader: r,
}) => {
  const book = await startNote(r)
  const p = r.page,
    mouse = p.mouse
  const b = (await board(r).boundingBox())!
  const move = (x: number, y: number) => mouse.move(b.x + x, b.y + y)
  const inkAt = (x: number, y: number) =>
    board(r).evaluate(
      (el, [x, y]) => {
        const c = el as HTMLCanvasElement
        const ratio = c.width / c.clientWidth
        return c.getContext('2d')!.getImageData(Math.round(x * ratio), Math.round(y * ratio), 1, 1)
          .data[3]
      },
      [x, y],
    )
  await r.button('Line').click()
  await board(r).dispatchEvent('keydown', { key: 'ф', code: 'KeyA' })
  await expect(r.button('Arrow')).toHaveAttribute('aria-pressed', 'true')
  await board(r).dispatchEvent('keydown', { key: 'д', code: 'KeyL' })
  await expect(r.button('Line')).toHaveAttribute('aria-pressed', 'true')
  await board(r).click({ position: { x: 120, y: 210 } })
  await drag(r, 120, 210, 121, 210)
  await expect(r.button('Save')).toBeDisabled()
  await expect(r.button('Undo drawing')).toBeDisabled()

  await move(120, 210)
  await mouse.down()
  await move(200, 125)
  await move(440, 250)
  await expect.poll(() => inkAt(280, 230)).toBeGreaterThan(0)
  expect(await inkAt(200, 125)).toBe(0)
  await p.keyboard.down('Shift')
  await expect.poll(() => inkAt(280, 210)).toBeGreaterThan(0)
  expect(await inkAt(280, 230)).toBe(0)
  await p.keyboard.up('Shift')
  await expect.poll(() => inkAt(280, 230)).toBeGreaterThan(0)
  await p.keyboard.down('Shift')
  await mouse.up()
  await p.keyboard.up('Shift')

  await board(r).press('a')
  await expect(r.button('Arrow')).toHaveAttribute('aria-pressed', 'true')
  await move(460, 315)
  await mouse.down()
  await move(180, 315)
  await expect.poll(() => inkAt(195, 322)).toBeGreaterThan(0)
  await p.keyboard.press('Escape')
  await mouse.up()
  await expect.poll(() => inkAt(195, 322)).toBe(0)
  await drag(r, 460, 315, 180, 315)
  await expect.poll(() => inkAt(195, 308)).toBeGreaterThan(0)
  // The head and shaft erase and undo together, including when only the wing is hit.
  await board(r).press('e')
  await board(r).click({ position: { x: 195, y: 323 } })
  await expect.poll(() => inkAt(300, 315)).toBe(0)
  await r.button('Undo drawing').click()
  await expect.poll(() => inkAt(300, 315)).toBeGreaterThan(0)
  await r.button('Save').click()
  await expect(board(r)).toHaveCount(0)
  const [mark] = await r.marks(book.id)
  const items = await art(r, mark)
  expect(items).toMatchObject([{ type: 'line' }, { type: 'arrow' }])
  for (const [i, item] of items.entries()) {
    if (!('points' in item)) throw Error('Expected a stroke')
    const [x, y, u, v] = item.points
    expect(item.points).toHaveLength(4)
    expect(v).toBe(y)
    expect(u - x).toBe(i === 0 ? 320 : -280)
  }
  const dest = r.path('diagram.md')
  await r.saveTo(dest)
  await r.button('Export').click()
  await expect
    .poll(async () =>
      (await readFile(dest, 'utf8').catch(() => '')).includes(
        '![Canvas](' + mark.canvas!.preview + ')',
      ),
    )
    .toBe(true)
})

test('reshapes either end, moves the entire arrow and keeps its direction across restart', async ({
  reader: r,
}) => {
  const book = await startNote(r)
  await r.button('Arrow').click()
  await drag(r, 180, 215, 480, 215)
  await board(r).press('v')
  await board(r).dblclick({ position: { x: 320, y: 215 } })
  await expect(r.label('Canvas text')).toHaveCount(0)
  await r.page.keyboard.down('Shift')
  await drag(r, 480, 215, 390, 385)
  await r.page.keyboard.up('Shift')
  // The snapped tip is now at (370,405). Move the tail while keeping the tip in place.
  await drag(r, 180, 215, 80, 175)
  await drag(r, 225, 290, 265, 300)
  await r.button('Ink color').click()
  await r.button('Use blue').click()
  await board(r).press('ArrowRight')
  await board(r).press('l')
  await expect(r.button('Line')).toHaveAttribute('aria-pressed', 'true')
  await drag(r, 540, 230, 640, 130)
  await board(r).press('v')
  await board(r).click({ position: { x: 590, y: 180 } })
  await r.page.keyboard.down('Shift')
  await drag(r, 640, 130, 563, 90)
  await r.page.keyboard.up('Shift')
  await r.button('Undo drawing').click()
  await r.button('Redo drawing').click()
  await r.button('Save').click()
  await expect(board(r)).toHaveCount(0)
  const [mark] = await r.marks(book.id)
  const [arrow, line] = await art(r, mark)
  expect(arrow).toMatchObject({ type: 'arrow', color: 'blue', size: 3 })
  expect(line.type).toBe('line')
  if (!('points' in arrow && 'points' in line)) throw Error('Expected two strokes')
  const [x, y, u, v] = arrow.points
  const [a, b, c, d] = line.points
  expect([u - x, v - y, a - x, b - y, c - a, d - b]).toEqual([290, 230, 419, 45, 0, -140])
  await r.restart()
  await r.open(book.title)
  await r.button('Read note on page 1').click()
  await r.button('Edit canvas').click()
  await expect(board(r)).toBeVisible()
  expect(await art(r, mark)).toEqual([arrow, line])
})

test('keeps canvas labels searchable and the passage linked when saving from a text box', async ({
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
  await r.button('Add note').click()
  await r.button('Canvas').click()
  await expect(board(r)).toBeVisible()
  await expect(r.label('Note page number')).toHaveCount(0)
  await drag(r, 120, 125, 235, 184)
  await board(r).press('t')
  const b = (await board(r).boundingBox())!
  await board(r).click({ position: { x: b.width - 30, y: 122 } })
  const input = r.label('Canvas text')
  await input.fill('Sketch of the Pequod')
  const field = (await input.boundingBox())!
  expect(field.x + field.width).toBeLessThan(b.x + b.width)
  await input.press('Control+Enter')
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
  const [mark] = await r.marks(book.id)
  expect(mark).toMatchObject({
    type: 'note',
    note: '',
    quote: expect.stringContaining('Call me Ishmael.'),
    span: expect.any(Object),
    canvas: { label: 'Sketch of the Pequod' },
  })
  expect(await art(r, mark)).toMatchObject([
    { type: 'pen' },
    { type: 'text', text: 'Sketch of the Pequod' },
  ])
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  const search = r.label('Search notes')
  await search.fill('Nonexistent')
  await expect(r.page.locator('.saved-note')).toHaveCount(0)
  await search.fill('pequod')
  await r.page.locator('.saved-note').click()
  await expect(r.page.locator('.note-source')).toContainText('Call me Ishmael.')
  await r.button('Edit canvas').click()
  await board(r).press('h')
  await drag(r, 310, 220, 420, 223)
  await r.button('Save').click()
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
  const [updated] = await r.marks(book.id)
  expect(updated).toMatchObject({ id: mark.id, span: mark.span, quote: mark.quote })
  expect(await art(r, updated)).toHaveLength(3)
})

test('cancels a text draft, edits through a highlight and finds space for a new graph', async ({
  reader: r,
}) => {
  const book = await startNote(r)
  const spot = { position: { x: 464, y: 292 } }
  await board(r).press('t')
  await board(r).click(spot)
  const input = r.label('Canvas text')
  await input.fill('Discard me')
  await input.press('Escape')
  await expect(r.button('Save')).toBeDisabled()
  await expect(r.button('Undo drawing')).toBeDisabled()
  await board(r).press('t')
  await board(r).click(spot)
  await input.fill('Wave')
  await input.press('Enter')
  await board(r).press('h')
  await drag(r, 458, 306, 537, 306)
  await board(r).press('v')
  await board(r).dblclick({ position: { x: 479, y: 306 } })
  await expect(input).toHaveValue('Wave')
  await input.fill('Phase')
  await input.press('Enter')
  await board(r).press('g')
  await r.button('Plot').click()
  await r.button('Save').click()
  await expect(r.button('Read note on page 1')).toBeVisible()
  const [mark] = await r.marks(book.id)
  const items = await art(r, mark)
  expect(items).toMatchObject([
    { type: 'text', text: 'Phase' },
    { type: 'highlighter' },
    { type: 'plot' },
  ])
  const [text, , plot] = items
  if (text.type === 'text' && plot.type === 'plot') {
    expect(
      text.x + 64 < plot.x ||
        text.x > plot.x + plot.width ||
        text.y + 30 < plot.y ||
        text.y > plot.y + plot.height,
    ).toBe(true)
  }
})

test('previews valid plots, edits their expression and discards a pending change', async ({
  reader: r,
}) => {
  const book = await startNote(r)
  await r.button('Plot function').click()
  const input = r.label('Function of x')
  await input.fill('foo()')
  await expect(r.button('Plot')).toBeDisabled()
  await input.fill('x²')
  await r.label('Minimum x').fill('-3')
  await r.label('Maximum x').fill('3')
  await r.button('Plot').click()
  await board(r).dblclick()
  await expect(input).toHaveValue('x²')
  await input.fill('cos(x)')
  await r.button('Update').click()
  await r.button('Save').click()
  await expect(r.button('Read note on page 1')).toBeVisible()
  const [mark] = await r.marks(book.id)
  expect(mark.note).toBe('')
  expect(await art(r, mark)).toMatchObject([
    { type: 'plot', from: -3, to: 3, expression: 'cos(x)' },
  ])
  await r.button('Read note on page 1').click()
  await r.button('Canvas').click()
  await board(r).click()
  await r.page.keyboard.press('Delete')
  await expect(r.button('Save')).toBeDisabled()
  await r.button('Cancel').click()
  await r.button('Discard changes').click()
  expect(await r.marks(book.id)).toEqual([mark])
})

test('pastes, drops and resizes images without importing books, and rejects invalid media', async ({
  reader: r,
}) => {
  const book = await startNote(r)
  const count = (await r.shelf()).books.length
  await r.page
    .locator('.canvas-workspace input[type=file]')
    .setInputFiles({ name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('bad') })
  await expect(r.page.locator('.canvas-feedback')).toContainText('Choose a PNG')
  await picture(r, 'drop')
  await expect(r.button('Save')).toBeEnabled()
  const zoom =
    parseInt(await r.page.locator('.canvas-zoom button:not(.icon-btn)').innerText()) / 100
  const cornerX = 180 + 120 * zoom + 6,
    cornerY = 160 + 70 * zoom + 6
  await drag(r, cornerX, cornerY, cornerX + 90, cornerY + 50)
  await board(r).press('t')
  await board(r).click({ position: { x: 482, y: 95 } })
  await r.label('Canvas text').fill('Before paste')
  await picture(r, 'paste', '.canvas-text')
  await expect(r.button('Save')).toBeEnabled()
  await r.button('Save').click()
  await expect(r.button('Read note on page 1')).toBeVisible()
  const [mark] = await r.marks(book.id)
  const items = await art(r, mark)
  expect(items).toMatchObject([
    { type: 'image', src: expect.stringMatching(/^data:image\/webp/) },
    { type: 'text', text: 'Before paste' },
    { type: 'image', width: 240 },
  ])
  if (items[0].type === 'image') expect(items[0].width).toBeGreaterThan(300)
  expect((await r.shelf()).books.length).toBe(count)
})

test('crops pasted margins, resizes the remaining diagram and can reveal the source after restart', async ({
  reader: r,
}) => {
  const book = await startNote(r)
  await picture(r, 'paste')
  const hint = r.page.locator('.canvas-hint')
  await expect(hint).toContainText('crop')
  const b = (await board(r).boundingBox())!
  const x = b.width / 2,
    y = b.height / 2
  const alpha = (dx: number, dy: number) =>
    board(r).evaluate(
      (el, [dx, dy]) => {
        const c = el as HTMLCanvasElement
        const scale = c.width / c.clientWidth
        return c
          .getContext('2d')!
          .getImageData(c.width / 2 + dx * scale, c.height / 2 + dy * scale, 1, 1).data[3]
      },
      [dx, dy],
    )
  // Preview follows the edge, and Escape discards the entire gesture.
  const mouse = r.page.mouse
  await mouse.move(b.x + x, b.y + y + 76)
  await expect(board(r)).toHaveCSS('cursor', 'ns-resize')
  await mouse.down()
  await mouse.move(b.x + x, b.y + y + 36)
  await expect.poll(() => alpha(0, 55)).toBe(0)
  await r.page.keyboard.press('Escape')
  await mouse.up()
  await expect.poll(() => alpha(0, 55)).toBe(255)
  await drag(r, x, y + 76, x + 20, y + 36)
  await expect.poll(() => alpha(0, 55)).toBe(0)
  await r.button('Undo drawing').click()
  await expect.poll(() => alpha(0, 55)).toBe(255)
  await r.button('Redo drawing').click()
  await expect.poll(() => alpha(0, 55)).toBe(0)
  await board(r).click()
  await drag(r, x - 126, y - 20, x - 86, y - 20)
  await board(r).click({ position: { x: x - 100, y } })
  await expect(hint).toHaveCount(0)
  await board(r).click()
  await drag(r, x + 126, y + 36, x + 226, y + 86)
  await drag(r, x, y, x + 20, y + 10)
  await r.button('Read').click()
  const preview = r.page.locator('.read-canvas img')
  // A scaled-down copy of the full bitmap would still be white here.
  const red = await preview.evaluate(async (el: HTMLImageElement) => {
    await el.decode()
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.drawImage(el, 0, 0, 100, 100)
    return ctx.getImageData(12, 80, 1, 1).data[0]
  })
  expect(red).toBeLessThan(100)
  await r.button('Save').click()
  await expect(r.button('Read note on page 1')).toBeVisible()
  const [mark] = await r.marks(book.id)
  const [image] = await art(r, mark)
  expect(image).toMatchObject({
    type: 'image',
    x: 420,
    y: 210,
    width: 300,
    height: 150,
    crop: { left: 40 / 240, top: 0, right: 1, bottom: 100 / 140 },
  })
  if (image.type !== 'image') throw Error('Expected the cropped image')
  const file = r.path('diagram.md')
  await r.saveTo(file)
  await r.button('Export').click()
  await expect
    .poll(async () => {
      const markdown = await readFile(file, 'utf8').catch(() => '')
      return markdown.includes(mark.canvas!.preview) && !markdown.includes(image.src)
    })
    .toBe(true)
  await r.restart()
  await r.open(book.title)
  await r.button('Read note on page 1').click()
  await r.button('Edit canvas').click()
  await board(r).click()
  await r.button('Zoom canvas in').click()
  const fit = (await board(r).boundingBox())!
  const u = fit.width / 2,
    v = fit.height / 2 + 8 * 1.2
  await drag(r, u - 186, v, u - 300, v)
  await drag(r, u - 36, v + 96, u - 36, v + 200)
  await r.button('Save').click()
  await expect(board(r)).toHaveCount(0)
  const [updated] = await r.marks(book.id)
  expect(updated.id).toBe(mark.id)
  expect(await art(r, updated)).toEqual([
    { ...image, crop: undefined, x: 360, width: 360, height: 210 },
  ])
})

test('composites live pen strokes on a file image and keeps the view while reading', async ({
  reader: r,
}) => {
  const book = await startNote(r)
  const bitmap = await r.page.evaluate(() => {
    const tile = document.createElement('canvas')
    tile.width = 200
    tile.height = 120
    const ctx = tile.getContext('2d')!
    ctx.fillStyle = '#135577'
    ctx.fillRect(0, 0, tile.width, tile.height)
    return tile.toDataURL().split(',')[1]
  })
  await r.label('Choose canvas image').setInputFiles({
    name: 'ocean.png',
    mimeType: 'image/png',
    buffer: Buffer.from(bitmap, 'base64'),
  })
  await expect(r.button('Save')).toBeEnabled()
  await r.button('Pen').click()
  await r.button('Ink color').click()
  await r.button('Use white').click()
  const b = (await board(r).boundingBox())!
  const x = b.x + b.width / 2,
    y = b.y + b.height / 2
  const redAtCenter = () =>
    board(r).evaluate((el) => {
      const node = el as HTMLCanvasElement
      return node.getContext('2d')!.getImageData(node.width / 2, node.height / 2, 1, 1).data[0]
    })
  await expect.poll(redAtCenter).toBeLessThan(80)
  const mouse = r.page.mouse
  await mouse.move(x - 65, y)
  await mouse.down()
  await mouse.move(x + 65, y, { steps: 10 })
  await expect.poll(redAtCenter).toBeGreaterThan(220)
  await r.page.keyboard.press('Escape')
  await mouse.up()
  await expect.poll(redAtCenter).toBeLessThan(80)
  await drag(r, b.width / 2 - 65, b.height / 2, b.width / 2 + 65, b.height / 2)
  await expect.poll(redAtCenter).toBeGreaterThan(220)
  await r.button('Zoom canvas in').click()
  const view = () =>
    board(r).evaluate((el) => [el.style.backgroundSize, el.style.backgroundPosition])
  const zoomed = await view()
  await r.page.keyboard.down('Space')
  await drag(r, 300, 212, 340, 240)
  await r.page.keyboard.up('Space')
  const moved = await view()
  expect(moved).not.toEqual(zoomed)
  await r.button('Read').click()
  await r.button('Edit canvas').click()
  await expect(board(r)).toBeVisible()
  expect(await view()).toEqual(moved)
  await r.button('Save').click()
  await expect(board(r)).toHaveCount(0)
  const [mark] = await r.marks(book.id)
  expect(await art(r, mark)).toMatchObject([
    { type: 'image', width: 200 },
    { type: 'pen', color: 'white' },
  ])
})

test('draws on a selected PDF area, retaining the original clipping and its anchor', async ({
  reader: r,
}) => {
  await r.pdf()
  const book = (await r.shelf()).books.find((b) => b.title === 'Harbor Almanac')!
  const sheet = (await r.sheet(1).boundingBox())!
  const mouse = r.page.mouse
  await r.button('Select area').click()
  await mouse.move(sheet.x + 0.13 * sheet.width, sheet.y + 0.24 * sheet.height)
  await mouse.down()
  await mouse.move(sheet.x + 0.88 * sheet.width, sheet.y + 0.54 * sheet.height, { steps: 10 })
  await mouse.up()
  await r.button('Add note').click()
  await r.button('Canvas').click()
  await expect(r.label('Note page number')).toHaveCount(0)
  await r.button('Draw on clipping').click({ delay: 150 })
  await expect(r.button('Select and move')).toHaveAttribute('aria-pressed', 'true')
  await r.button('Pen').click()
  await drag(r, 360, 290, 530, 360)
  await r.button('Eraser').click()
  await drag(r, 370, 330, 590, 319)
  await r.button('Highlighter').click()
  await drag(r, 370, 310, 610, 310)
  await r.button('Save').click()
  await expect(board(r)).toHaveCount(0)
  const [mark] = await r.marks(book.id)
  expect(mark.type).toBe('clip')
  expect(mark.image).toMatch(/^data:image/)
  expect(mark.image).not.toEqual(mark.canvas?.preview)
  expect(await art(r, mark)).toMatchObject([
    { type: 'image', source: { endPage: 1 } },
    { type: 'highlighter' },
  ])
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  await r.button('Read note on page 1').click()
  await expect(r.button('Edit canvas').locator('img')).toBeVisible()
  await expect(r.page.getByRole('img', { name: 'Selected area' })).toHaveCount(0)
  await r.button('Show clipping').click()
  await expect(r.page.locator('.note-editor > img')).toHaveAttribute('src', mark.image!)
})

test('Full access reads and edits an existing handwritten solution without an attachment', async ({
  reader: r,
}) => {
  const book = await startNote(r)
  await drag(r, 120, 115, 270, 165)
  await r.button('Ink color').click()
  await r.button('Use violet').click()
  await drag(r, 120, 250, 220, 250)
  await r.label('Note page number').fill('2')
  await r.button('Save').click()
  await expect(r.button('Read note on page 2')).toBeVisible()
  const [original] = await r.marks(book.id)
  expect(original.note).toBe('')
  await r.restart()
  await r.open(book.title)
  await r.button('Ask Codex').click()
  await r.button('Full access').click()
  await r.ask('Review my handwritten solution')
  const limited = await r.audit()
  expect(limited.at(-3).methods).toEqual(expect.arrayContaining(['list_notes', 'read_note']))
  expect(JSON.parse(limited.at(-1).text).notes).toEqual([])

  await r.allowSpoilers()
  await r.button('New chat').click()
  await r.ask('Review my handwritten solution')
  const audit = await r.audit()
  expect(audit.at(-3)).toMatchObject({
    type: 'question',
    openPage: 1,
    savedNotes: [],
    earlierConversation: [],
    images: 0,
  })
  expect(JSON.parse(audit.at(-2).text).notes).toMatchObject([{ page: 2, canvas: 'Drawing' }])
  expect(audit.at(-2).hasImage).toBe(false)
  expect(audit.at(-1)).toMatchObject({
    success: true,
    text: expect.stringContaining('violet'),
    imageHash: createHash('sha256').update(original.canvas!.preview).digest('hex'),
  })
  expect(JSON.stringify(audit)).not.toContain(original.id)
  expect(await r.marks(book.id)).toEqual([original])
  await expect(r.button('Note saved · p. 2')).toHaveCount(0)

  const ink = await art(r, original)
  // Reading it in the previous question did not pin the note or grant a lasting number.
  await r.ask('Recolor my note')
  expect((await r.audit()).at(-1).success).toBe(false)
  await r.ask('Add both solutions to my handwritten note')
  expect((await r.audit()).slice(-4)).toMatchObject([
    { type: 'question', savedNotes: [], openPage: 1 },
    { success: true, text: expect.stringContaining('Drawing') },
    { success: true, hasImage: true },
    { success: true, text: expect.stringContaining('Updated the same note') },
  ])
  await r.restart()
  await r.open(book.title)
  const marks = await r.marks(book.id)
  expect(marks).toEqual([{ ...original, note: '1. $x=2$\n2. $y=3$', textSource: { endPage: 2 } }])
  expect(await art(r, marks[0])).toEqual(ink)
  await r.button('Note saved · p. 2').click()
  await expect(r.page.locator('.note-reading .katex')).toHaveCount(2)
  await r.button('Done').click()

  await r.button('New chat').click()
  await r.ask('Make my violet stroke blue')
  await r.restart()
  await r.open(book.title)
  const [changed] = await r.marks(book.id)
  expect(changed).toMatchObject({ id: original.id, page: 2, note: marks[0].note })
  expect(await art(r, changed)).toEqual([ink[0], { ...ink[1], color: 'blue' }])

  await r.button('Full access').click()
  await r.ask('Review my handwritten solution')
  const off = await r.audit()
  expect(off.at(-3).methods).not.toContain('list_notes')
  expect(off.at(-3).methods).not.toContain('read_note')
  expect(off.at(-1)).toMatchObject({ success: false, hasImage: false })
})

for (const answer of ['Use the blue drawing on page 1', '@note2'])
  test(
    'chooses between two handwritten notes on the same page after clarification with ' + answer,
    async ({ reader: r }) => {
      const book = await startNote(r)
      for (const second of [false, true]) {
        if (second) await r.button('Add canvas note').click()
        const color = second && answer !== '@note2' ? 'rose' : 'blue'
        await r.button('Ink color').click()
        await r.button('Use ' + color).click()
        await drag(r, 120, second ? 165 : 115, 270, second ? 115 : 165)
        await r.button('Save').click()
        await expect(board(r)).toHaveCount(0)
      }
      const before = await r.marks(book.id)
      expect(before.map((m) => m.canvas?.label)).toEqual(['Drawing', 'Drawing'])
      await r.button('Close navigation').click()
      await r.button('Ask Codex').click()
      await r.button('Full access').click()
      if (answer === '@note2') {
        await r.allowSpoilers()
        await r.button('Add a reference').click()
        await r.button('Add pages…').click()
        await r.page.locator('#attach-pages').fill('2')
        await r.button('Add to question').click()
      }
      await r.ask('Add both solutions to my note')
      await expect(r.page.locator('.chat-answer').last()).toContainText('Which note should I edit?')
      expect(await r.marks(book.id)).toEqual(before)
      const listed = JSON.parse((await r.audit()).at(-3).text).notes
      expect(listed.map((n: { number: number }) => n.number)).toEqual([1, 2])
      const chosen =
        answer === '@note2'
          ? before[1]
          : before.find((m) => m.canvas?.description.includes('blue'))!
      const ink = await art(r, chosen)
      if (answer === '@note2') {
        await r.restart()
        await r.open(book.title)
        await r.label('Question for Codex').fill('Leave @note1 alone.')
        await r.button('Send question').click()
        await expect(r.page.getByText(/Reply with just the note label/)).toBeVisible()
        await r.label('Question for Codex').fill('@note3, please.')
        await r.button('Send question').click()
        await expect(
          r.page.getByText('Choose a note number from the previous reply.'),
        ).toBeVisible()
      }
      await r.ask(answer)
      await r.restart()
      await r.open(book.title)
      expect(await r.marks(book.id)).toEqual(
        before.map((m) =>
          m.id === chosen.id
            ? {
                ...m,
                note: '1. $x=2$\n2. $y=3$',
                ...(answer === '@note2' && { textSource: { endPage: 2 } }),
              }
            : m,
        ),
      )
      expect(await art(r, chosen)).toEqual(ink)
      if (answer === '@note2') {
        await r.button('Note saved · p. 1').click()
        await r.button('Edit').click()
        await r.label('Note').fill('')
        await r.button('Save').click()
        await expect(r.page.locator('.note-editor')).toHaveCount(0)
        expect(await r.marks(book.id)).toEqual(before)
      }
    },
  )

test('edits a mixed note on a rotated, trimmed PDF without moving the clipping or changing ink', async ({
  reader: r,
}) => {
  await r.pdf()
  const book = (await r.shelf()).books.find((b) => b.title === 'Harbor Almanac')!
  const trim = async () => {
    await r.button('Page zoom').click()
    await r.page.getByRole('menuitemcheckbox', { name: 'Trim margins' }).click()
  }
  await trim()
  await r.button('Page zoom').click()
  await r.menu('Rotate page right').click()
  await expect(r.sheet(1)).toHaveAttribute('data-rotation', '90')
  // Same disk as pdf-margins.spec. Measure on the full rotated page, including margins.
  const full = (await r.sheet(1).locator('canvas').boundingBox())!
  expect(full.width).toBeGreaterThan((await r.sheet(1).boundingBox())!.width * 1.1)
  await r.button('Select area').click()
  await r.page.mouse.move(full.x + full.width * 0.26, full.y + full.height * 0.65)
  await r.page.mouse.down()
  await r.page.mouse.move(full.x + full.width * 0.35, full.y + full.height * 0.78, { steps: 5 })
  await r.page.mouse.up()
  await r.button('Add note').click()
  await r.label('Note').fill('Lecture 3 — keep $a^2$.')
  await r.button('Canvas').click()
  await board(r).hover({ position: { x: 120, y: 115 } })
  await drag(r, 120, 115, 270, 165)
  await board(r).press('t')
  await board(r).click({ position: { x: 120, y: 215 } })
  await r.label('Canvas text').fill('Draft')
  await r.button('Save').click()
  await expect(board(r)).toHaveCount(0)
  const [before] = await r.marks(book.id)
  expect(before.boxes).toEqual([
    {
      page: 1,
      x: expect.closeTo(0.65),
      y: expect.closeTo(0.65),
      w: expect.closeTo(0.13),
      h: expect.closeTo(0.09),
    },
  ])
  const items = await art(r, before)
  expect(items).toMatchObject([{ type: 'pen' }, { type: 'text', text: 'Draft' }])
  await r.button('Ask Codex').click()
  await r.button('Full access').click()
  await r.button('Book access').click()
  await r.page.getByRole('switch', { name: 'Search the open book' }).click()
  await r.page.keyboard.press('Escape')
  await r.button('Remove current page').click()
  await r.ask('Label the disk and add both solutions')
  const audit = await r.audit()
  expect(audit.at(-3).imageHash).toBe(
    createHash('sha256').update(before.canvas!.preview).digest('hex'),
  )
  expect(audit.at(-2).imageHash).toBe(createHash('sha256').update(before.image!).digest('hex'))
  expect(audit.at(-1)).toMatchObject({ success: true, hasImage: true })
  await r.ask('Put the clipping behind my ink')
  await trim()
  await r.restart()
  await r.open(book.title)
  const sheet = r.sheet(1)
  expect(await sheet.locator('canvas').boundingBox()).toEqual(await sheet.boundingBox())
  const marks = await r.marks(book.id)
  expect(marks).toEqual([
    { ...before, note: before.note + '\n\n1. $x=2$\n2. $y=3$', canvas: expect.anything() },
  ])
  expect(await art(r, marks[0])).toMatchObject([
    { type: 'image' },
    items[0],
    { type: 'text', text: 'Disk' },
  ])
  await r.button('Note saved · p. 1').last().click()
  await expect(r.page.locator('.note-reading .katex')).toHaveCount(3)
  await r.button('Go to note source').click()
  await expect(sheet.locator('.found-quote')).toBeVisible()
})

test('Codex can revise a reader drawing after it is attached and preserves the written note', async ({
  reader: r,
}) => {
  const book = await startNote(r)
  await drag(r, 120, 255, 360, 122)
  await board(r).press('t')
  await board(r).click({ position: { x: 120, y: 114 } })
  await r.label('Canvas text').fill('Potential')
  await r.button('Edit').click()
  await r.label('Note').fill('Compare $x^2$ with a line.')
  await r.button('Save').click()
  await expect(r.button('Read note on page 1')).toBeVisible()
  const [before] = await r.marks(book.id)
  await r.button('Ask Codex').click()
  await r.button('Full access').click()
  await r.ask('Explain this note')
  const questions = async () => (await r.audit()).filter((e) => e.type === 'question')
  expect(JSON.stringify((await questions()).at(-1))).not.toContain('Potential')
  await r.button('Add a reference').click()
  await r.page.locator('.add-context > button').filter({ hasText: 'Notes & bookmarks' }).click()
  await r.page.locator('.attach-marks button').first().click()
  await r.ask('Turn my rough line into a plot')
  expect((await questions()).at(-1).savedNotes[0].canvas).toContain('Potential')
  const marks = await r.marks(book.id)
  expect(marks).toHaveLength(1)
  const [after] = marks
  expect(after).toMatchObject({ id: before.id, page: before.page, note: before.note })
  expect(after.canvas?.key).not.toEqual(before.canvas?.key)
  expect(await art(r, after)).toMatchObject([
    { type: 'text', x: 50, y: 30, text: 'Potential' },
    { type: 'plot', expression: 'x^2', x: 50, y: 100 },
  ])
  await r.button('Note saved · p. 1').click()
  await r.button('Edit canvas').click()
  await board(r).press('p')
  await drag(r, 330, 210, 387, 203)
  await r.button('Save').click()
  await expect(board(r)).toHaveCount(0)
  const [final] = await r.marks(book.id)
  expect(await art(r, final)).toMatchObject([{ type: 'text' }, { type: 'plot' }, { type: 'pen' }])
})

test('Codex receives ordered endpoints, reverses an arrow and rejects a collapsed one', async ({
  reader: r,
}) => {
  await r.pdf()
  const book = (await r.shelf()).books.find((b) => b.title === 'Harbor Almanac')!
  await r.button('Ask Codex').click()
  await r.button('Full access').click()
  await r.ask('Draw an axis and a vector')
  const [original] = await r.marks(book.id)
  const first = await art(r, original)
  expect(first).toMatchObject([
    { type: 'line', points: [80, 300, 540, 300] },
    { type: 'arrow', points: [80, 300, 460, 110] },
  ])
  await r.ask('Reverse the vector')
  const audit = await r.audit()
  expect(audit.filter((e) => e.type === 'question').at(-1).savedNotes[0].canvas).toContain(
    'points [80,300,460,110]',
  )
  expect(audit.at(-1)).toMatchObject({ success: true, hasImage: true })
  const [edited] = await r.marks(book.id)
  expect(edited.id).toBe(original.id)
  expect(edited.canvas!.preview).not.toEqual(original.canvas!.preview)
  expect(await art(r, edited)).toEqual([first[0], { ...first[1], points: [460, 110, 80, 300] }])
  await r.ask('Collapse the vector')
  expect((await r.audit()).at(-1).success).toBe(false)
  expect(await r.marks(book.id)).toEqual([edited])
})

test('Codex creates an editable canvas, updates the same note, uses shared images and leaves failed edits untouched', async ({
  reader: r,
}) => {
  await r.pdf()
  const book = (await r.shelf()).books.find((b) => b.title === 'Harbor Almanac')!
  await r.button('Ask Codex').click()
  await r.ask('Sketch the wave')
  expect(await r.marks(book.id)).toEqual([])
  expect((await r.audit()).find((e) => e.type === 'thread').drawingTools).toEqual([])
  await r.button('Full access').click()
  await r.ask('Sketch the wave')
  await r.button('Note saved · p. 1').click()
  await expect(r.button('Edit canvas')).toBeVisible()
  await r.button('Done').click()
  const [mark] = await r.marks(book.id)
  const first = await art(r, mark)
  expect(first).toMatchObject([
    { type: 'text' },
    { type: 'plot' },
    { type: 'highlighter' },
    { type: 'pen' },
  ])
  const audit = await r.audit()
  expect(audit.filter((e) => e.type === 'thread').at(-1).drawingTools).toEqual([
    'add_note',
    'update_note',
  ])
  expect(audit.at(-1)).toMatchObject({ type: 'result', hasImage: true, success: true })
  await r.ask('Label the same drawing')
  const [updated] = await r.marks(book.id)
  expect(updated.id).toBe(mark.id)
  expect(updated.note).toBe('Period $2π$')
  expect(
    (await r.audit()).filter((e) => e.type === 'question').at(-1).savedNotes[0].canvas,
  ).toContain('#1 text')
  const items = await art(r, updated)
  expect(items).toMatchObject([
    { text: 'Amplitude' },
    first[1],
    first[2],
    { type: 'pen' },
    { text: 'Peak' },
  ])
  expect(items[3]).not.toEqual(first[3])
  await r.ask('Break the drawing')
  expect(await r.marks(book.id)).toEqual([updated])
  expect((await r.audit()).at(-1).success).toBe(false)
  await picture(r, 'paste', '.chat-pane')
  await expect(r.page.locator('.chat-pane img').last()).toBeVisible()
  await r.ask('Use the supplied picture')
  const [withPhoto] = await r.marks(book.id)
  const photo = (await art(r, withPhoto)).at(-1)
  expect(photo).toMatchObject({ type: 'image', width: 200, x: 610 })
  await r.ask('Crop the supplied picture')
  const [trimmed] = await r.marks(book.id)
  expect(trimmed.id).toBe(withPhoto.id)
  expect(await art(r, trimmed)).toEqual([
    ...items,
    {
      ...photo,
      x: 650,
      width: 160,
      height: 81.7,
      crop: { left: 0.2, top: 0, right: 1, bottom: 0.7 },
    },
  ])
  await r.button('Add a reference').click()
  await r.page.locator('.add-context > button').filter({ hasText: 'Notes & bookmarks' }).click()
  await r.page.locator('.attach-marks button').first().click()
  await r.ask('Explain this note')
  const question = (await r.audit()).filter((e) => e.type === 'question').at(-1)
  expect(question.images).toBeGreaterThan(0)
  expect(question.savedNotes[0].canvas).toContain('#6 image [650,120,160,82] crop')
  expect(question.references.some((c: { text: string }) => c.text.includes('Amplitude'))).toBe(true)
  expect(JSON.stringify(question)).not.toContain('base64')
  await r.ask('Enlarge the plot, title and cropped picture together')
  const [enlarged] = await r.marks(book.id)
  expect(enlarged.id).toBe(trimmed.id)
  expect(await art(r, enlarged)).toEqual([
    { ...items[0], x: 100, y: 50, size: 36 },
    { ...items[1], x: 100, y: 155, width: 630, height: 405 },
    ...items.slice(2),
    {
      ...photo,
      x: 985,
      y: 170,
      width: 240,
      height: 122.6,
      crop: { left: 0.2, top: 0, right: 1, bottom: 0.7 },
    },
  ])
})
