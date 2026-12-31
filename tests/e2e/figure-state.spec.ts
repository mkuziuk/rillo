import { test, expect, type ReaderApp } from './app'

async function addFigure(r: ReaderApp, html: string) {
  await r.pdf()
  const book = (await r.shelf()).books.find((b) => b.title === 'Harbor Almanac')!
  await r.page.evaluate(
    async ({ bookId, html }) => {
      const time = Date.now()
      const chat = { id: crypto.randomUUID(), title: 'Figures', bookId, updated: time }
      await window.rillo.saveMessage(
        {
          id: crypto.randomUUID(),
          bookId,
          chatId: chat.id,
          role: 'user',
          text: 'Draw the tiles.',
          time,
        },
        chat,
      )
      await window.rillo.saveMessage({
        id: crypto.randomUUID(),
        bookId,
        chatId: chat.id,
        role: 'assistant',
        text: '',
        visuals: [{ title: 'Tiles', html, height: 200 }],
        time: time + 1,
      })
      await window.rillo.update({
        type: 'edit',
        ids: [bookId],
        changes: { chatId: chat.id, chatOpen: true },
      })
    },
    { bookId: book.id, html },
  )
  await r.restart()
  await r.open(book.title)
  await r.button('Add to canvas').click()
  await r.button('Interact').click()
  return { book, frame: r.page.frameLocator('.canvas-live iframe') }
}

async function saveFigure(r: ReaderApp, bookId: string) {
  await r.button('Save').click()
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
  const [mark] = await r.marks(bookId)
  const [item] = await r.page.evaluate(
    (m) => window.rillo.getCanvas(m.bookId, m.id, m.canvas!.key),
    mark,
  )
  if (item.type !== 'image') throw new Error('Expected the graph')
  return { item, preview: mark.canvas!.preview }
}

type Point = { x: number; y: number }

async function gesture(r: ReaderApp, point: Point, to?: Point) {
  // Electron's offscreen host doesn't forward native pointer events to
  // cross-process frames. Dispatch the gesture in the live frame's viewport.
  const live = (await (await r.page
    .locator('.canvas-live iframe')
    .elementHandle())!.contentFrame())!
  const client = await r.page.context().newCDPSession(live)
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    ...point,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  })
  if (to)
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      ...to,
      button: 'left',
      buttons: 1,
    })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    ...(to ?? point),
    button: 'left',
    clickCount: 1,
  })
  await client.detach()
}

test('remembers a tile at a different zoom and the still in the note matches it', async ({
  reader: r,
}) => {
  const { book, frame } = await addFigure(
    r,
    `
    <canvas width="450" height="140" style="display:block;width:100%"></canvas>
    <input type="range" min="2" max="9" value="2"><output></output>
    <script>
      const tiles = document.querySelector('canvas'), size = document.querySelector('input')
      const ctx = tiles.getContext('2d')
      let column = 1
      function draw() {
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0,0,450,140)
        const w = 450 / size.value
        ctx.fillStyle = '#5533cc'
        ctx.fillRect((column-1)*w,0,w,140)
        document.querySelector('output').value = column + ' of ' + size.value
      }
      size.oninput = () => { column=1; draw() }
      tiles.onclick = e => {
        const box = tiles.getBoundingClientRect()
        column = 1 + Math.floor(size.value*(e.clientX-box.x)/box.width)
        draw()
      }
      draw()
    </script>`,
  )
  await r.button('Zoom canvas out').click()
  await frame.getByRole('slider').press('ArrowRight')
  const grid = frame.locator('canvas')
  const point = await grid.evaluate((el) => {
    const box = el.getBoundingClientRect()
    return { x: box.x + box.width * 0.8, y: box.y + 30 }
  })
  await gesture(r, point)
  await expect(frame.locator('output')).toHaveText('3 of 3')
  await r.button('Done').click()
  await r.button('Undo drawing').click()
  await r.button('Interact').click()
  await expect(frame.locator('output')).toHaveText('1 of 2')
  await r.button('Done').click()
  await r.button('Redo drawing').click()
  await r.button('Actual size').click()
  await r.button('Interact').click()
  await expect(frame.locator('output')).toHaveText('3 of 3')
  const { item, preview } = await saveFigure(r, book.id)
  for (const source of [item.src, preview]) {
    const color = await r.page.evaluate(async (source) => {
      const img = new Image()
      img.src = source
      await img.decode()
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.drawImage(img, 0, 0, 100, 100)
      return [...ctx.getImageData(80, 35, 1, 1).data]
    }, source)
    expect(color[0]).toBeLessThan(110)
    expect(color[2]).toBeGreaterThan(180)
  }
  await expect(r.page.frameLocator('.chat-visual iframe').locator('output')).toHaveText('1 of 2')
})

test('direct Save and Read remember control choices without copying private text', async ({
  reader: r,
}) => {
  const html = `<input type="checkbox"><input type="radio" name="s" checked><input type="radio" name="s">
  <select><option>One</option><option>Two</option></select>
  <input type="number" value="7">
  <input type="text"><input type="password"><textarea></textarea><output></output>
  <script>
    const box=document.querySelector('input')
    box.onchange=()=>document.querySelector('output').value=box.checked ? 'On' : 'Off'
  </script>`
  const { book, frame } = await addFigure(r, html)
  await frame.getByRole('checkbox').press('Space')
  await frame.getByRole('radio').last().press('Space')
  await frame.locator('select').press('t')
  await frame.getByRole('spinbutton').press('ArrowUp')
  await frame.locator('[type=text]').fill('private answer')
  await frame.locator('[type=password]').fill('private password')
  await frame.locator('textarea').fill('private explanation')
  await r.button('Read').click()
  await expect(r.button('Edit canvas').locator('img')).toBeVisible()
  await r.button('Edit canvas').click()
  await r.button('Interact').click()
  await expect(frame.locator('output')).toHaveText('On')
  await expect(frame.getByRole('radio').last()).toBeChecked()
  await expect(frame.locator('select')).toHaveValue('Two')
  await expect(frame.getByRole('spinbutton')).toHaveValue('8')
  for (const field of ['[type=text]', '[type=password]', 'textarea'])
    await expect(frame.locator(field)).toHaveValue('')
  await frame.getByRole('spinbutton').press('ArrowUp')
  const { item } = await saveFigure(r, book.id)
  expect(JSON.stringify(item)).not.toContain('private')
  expect(item.visual).toMatchObject({
    html,
    state: [
      ['checkbox', [0], 1],
      ['radio', [2], 1],
      ['select', [3], 1],
      ['number', [4], 9],
    ],
  })
})

test('changing the paper replays the saved slider in the preview and the editor', async ({
  reader: r,
}) => {
  const { book, frame } = await addFigure(
    r,
    `<input type="range" min="0" max="4" value="1">
    <div style="width:40%;height:100px;margin:auto;background:red"></div>
    <script>
      const input=document.querySelector('input')
      input.oninput=()=>document.querySelector('div').style.background=input.value==='2'?'blue':'red'
    </script>`,
  )
  await frame.getByRole('slider').press('ArrowRight')
  const { item } = await saveFigure(r, book.id)
  await r.button('Close chat').click()
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  const thumbnail = r.button('Read note on page 1')
  const [before] = await r.marks(book.id)
  await expect(thumbnail.locator('img')).toHaveAttribute('src', before.canvas!.preview)
  await r.button('Reading settings').click()
  await r.button('Night').click()
  await r.page.keyboard.press('Escape')
  await expect
    .poll(() =>
      thumbnail.locator('img').evaluate(async (el) => {
        const image = el as HTMLImageElement
        await image.decode()
        const ctx = document.createElement('canvas').getContext('2d')!
        ctx.drawImage(image, 0, 0, 100, 100)
        const [r, , b] = ctx.getImageData(50, 50, 1, 1).data
        return ctx.getImageData(20, 50, 1, 1).data[0] < 30 && r < 10 && b > 240
      }),
    )
    .toBe(true)
  await thumbnail.click()
  await r.button('Edit canvas').click()
  await r.button('Interact').click()
  await expect(frame.getByRole('slider')).toHaveValue('2')
  await r.button('Done').click()
  await r.button('Cancel').click()
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
  expect(await r.marks(book.id)).toEqual([before])
  expect(
    await r.page.evaluate((m) => window.rillo.getCanvas(m.bookId, m.id, m.canvas!.key), before),
  ).toEqual([item])
})

test('a failed still never overwrites the last drawing or closes the note on Save', async ({
  reader: r,
}) => {
  const { book, frame } = await addFigure(
    r,
    `<input type="range" value="1">
    <script>document.querySelector('input').oninput=()=>{
      if(window===parent) console.error('Cannot redraw the tiles')
    }</script>`,
  )
  await frame.getByRole('slider').press('ArrowRight')
  await r.button('Save').click()
  await expect(r.page.locator('.canvas-feedback')).toContainText('unchanged')
  expect(await r.marks(book.id)).toHaveLength(0)
  await r.button('Interact').click()
  await expect(frame.getByRole('slider')).toHaveValue('1')
  await r.button('Done').click()
  await r.button('Cancel').click()
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
})

test('scripted input and a second message channel cannot edit the canvas', async ({
  reader: r,
}) => {
  const { book, frame } = await addFigure(
    r,
    `<input type="range" value="1"><input type="checkbox"><output>Loading</output>
    <script>
      if (parent !== window) {
        const input = document.querySelector('input')
        input.value = 42
        input.dispatchEvent(new Event('input', { bubbles: true }))
        document.querySelector('[type=checkbox]').click()
        const { port1, port2 } = new MessageChannel()
        parent.postMessage({ type: 'figure-controls' }, '*', [port2])
        port1.postMessage(['range', [0], 24])
        parent.postMessage(['range', [0], 37], '*')
        document.querySelector('output').value = 'Ready'
      }
    </script>`,
  )
  await expect(frame.locator('output')).toHaveText('Ready')
  await r.button('Done').click()
  const { item } = await saveFigure(r, book.id)
  expect(item.visual).toBeDefined()
  expect(item.visual?.state).toBeUndefined()
})

test('restores a dragged SVG point using its position in the plot', async ({ reader: r }) => {
  const { book, frame } = await addFigure(
    r,
    `<svg width="300" height="100">
    <circle cx="30" cy="50" r="15" fill="purple"></circle>
    </svg><output>10%</output>
    <script>
      const graph=document.querySelector('svg'), dot=document.querySelector('circle')
      let active=false
      dot.onpointerdown=e=>{ dot.setPointerCapture(e.pointerId); active=true }
      dot.onpointerup=()=>{active=false}
      dot.onpointermove=e=>{
        if(!active)return
        const rect=graph.getBoundingClientRect()
        dot.setAttribute('cx',e.clientX-rect.x)
        document.querySelector('output').value = Math.round((e.clientX-rect.x)/rect.width*100)+'%'
      }
    </script>`,
  )
  const start = await frame.locator('circle').evaluate((node) => {
    const rect = node.getBoundingClientRect()
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  })
  await gesture(r, start, { x: start.x + 180, y: start.y })
  await expect(frame.locator('output')).toHaveText('70%')
  await r.button('Done').click()
  await r.button('Interact').click()
  await expect(frame.locator('output')).toHaveText('70%')
  const { item } = await saveFigure(r, book.id)
  expect(item.visual?.state).toEqual([['drag', [0, 0], 0.1, 0.5, 0.7, 0.5]])
})
