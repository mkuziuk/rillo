import { writeFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import { expect, test, type ReaderApp } from './app'

async function avoidSpoilers(r: ReaderApp) {
  await r.button('Book access').click()
  const toggle = r.page.getByRole('switch', { name: 'Avoid spoilers' })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await r.page.keyboard.press('Escape')
}

async function lastQuestion(r: ReaderApp) {
  return (await r.audit()).findLast((event) => event.type === 'question')
}

async function lastNoteList(r: ReaderApp) {
  const events = await r.audit()
  const result = events[events.findLastIndex((event) => event.type === 'question') + 1]
  expect(result).toMatchObject({ type: 'result', success: true })
  return JSON.parse(result.text).notes
}

test('discusses a removed page only from permitted history and never as a live page', async ({
  reader: r,
}) => {
  const pdf = await PDFDocument.create()
  pdf.setTitle('Logbook')
  for (const word of ['Departure', 'Homecoming']) pdf.addPage().drawText(word)
  await writeFile(r.path('Logbook.pdf'), await pdf.save())
  pdf.getPage(1).setSize(640, 480)
  pdf.addPage().drawText('A green lantern in the fog.')
  await writeFile(r.path('extended.pdf'), await pdf.save())
  await r.import(r.path('Logbook.pdf'))
  await r.size(1520, 900)
  await r.open('Logbook')
  await r.button('Table of contents').click()
  const thumbnails = r.page.locator('.thumbnail img')
  await expect(thumbnails).toHaveCount(2)
  const homecoming = await thumbnails.nth(1).getAttribute('src')
  await r.button('Ask Codex').click()
  await r.allowSpoilers()
  await r.button('Full access').click()
  await r.ask('Append the temporary page')
  expect((await r.audit()).at(-1)).toMatchObject({
    success: false,
    text: expect.stringContaining('book changed'),
  })
  await expect(r.pageCount()).toHaveText('1 of 3')
  await expect(thumbnails).toHaveCount(3)
  expect(await thumbnails.nth(1).getAttribute('src')).not.toBe(homecoming)
  await r.go(3)
  await r.ask('Read the temporary page')
  await expect(r.page.locator('.chat-answer').last()).toContainText('green lantern')
  await r.button('Undo edit').click()
  await expect(r.pageCount()).toHaveText(/of 2$/)
  await expect(thumbnails).toHaveCount(2)
  await r.restart()
  await r.open('Logbook')
  await expect(r.button('Full access')).toHaveAttribute('aria-pressed', 'true')
  await r.ask('Read the temporary page')
  expect((await r.audit()).at(-1)).toMatchObject({ type: 'result', success: false })
  const { earlierConversation, references } = await lastQuestion(r)
  expect(earlierConversation.at(-2).text).toContain('[p. 3] A green lantern')
  expect(earlierConversation.at(-1).text).toContain('A green lantern [p. 3]')
  expect(JSON.stringify(references)).not.toContain('green lantern')

  await r.button('Full access').click()
  await r.ask('Follow up without Full access')
  expect(JSON.stringify((await lastQuestion(r)).earlierConversation)).not.toContain('green lantern')
  await r.button('Full access').click()
  await avoidSpoilers(r)
  await r.ask('Follow up with Avoid spoilers')
  expect(JSON.stringify((await lastQuestion(r)).earlierConversation)).not.toContain('green lantern')
})

test('keeps new questions usable after Undo shortens a reflowable book', async ({ reader: r }) => {
  await r.import(await r.newDocument('A single line before editing.', 'Log.txt'))
  await r.open('Log')
  await r.button('Ask Codex').click()
  await r.button('Full access').click()
  await r.ask('Append the temporary section')
  await expect(r.pageCount()).not.toHaveText('1 of 1')
  const last = Number((await r.pageCount().innerText()).split(' of ').at(-1))
  await r.go(last)
  await expect
    .poll(async () => (await r.shelf()).books.find((book) => book.title === 'Log')?.position?.page)
    .toBe(last)
  await r.button('Undo edit').click()
  await expect(r.pageCount()).toHaveText('1 of 1')
  await r.ask('First question after Undo')
  await r.ask('What did I just ask?')
  expect((await lastQuestion(r)).earlierConversation.slice(-2)).toMatchObject([
    { role: 'user', text: expect.stringContaining('First question after Undo') },
    { role: 'assistant' },
  ])
})

const compass = (r: ReaderApp) =>
  r.page.locator('.flow-book p').filter({ hasText: 'Charts and a compass.' })

async function askAboutRoute(r: ReaderApp, request: string) {
  // Keep the second match on the tall page and beyond the shorter page
  // without depending on the width of the platform's fallback font.
  const start = 'The tide rose at dawn.\n\n'.repeat(14)
  const path = await r.newDocument(
    'Charts.\n\n' + start + 'Charts and a compass.\n\n' + start.repeat(3),
    'Route.txt',
  )
  await r.import(path)
  await r.size(1440, 975)
  await r.open('Route')
  await r.button('Ask Codex').click()
  await r.allowSpoilers()
  await r.button('Remove current page').click()
  await expect(compass(r)).toBeInViewport()
  await r.ask(request)
  expect((await lastQuestion(r)).references).toEqual([])
  const original = (await r.audit()).at(-1).text
  expect(original).toContain('compass')
  if (request === 'Search the opening') expect(original.match(/\[p\. 1\]/g)).toHaveLength(2)
  const word = r.page.locator('.chat-answer strong').first()
  await expect(word).toHaveText('compass')
  return word
}

for (const request of ['Read the opening', 'Search the opening']) {
  test(request + ' and recheck its quoted reply after reflow', async ({ reader: r }) => {
    const word = await askAboutRoute(r, request)
    await word.dblclick()
    await r.button('Quote in chat').click()
    await r.ask('Remember this')
    expect((await lastQuestion(r)).references[0].text).toBe('compass')

    await r.size(810, 590)
    await avoidSpoilers(r)
    await r.go(1)
    await expect(compass(r)).not.toBeInViewport()
    await r.ask(request)
    const narrowed = (await r.audit()).at(-1)
    expect(narrowed).toMatchObject({ success: true })
    expect(narrowed.text).toContain('Charts')
    expect(narrowed.text).not.toContain('compass')
    const history = (await lastQuestion(r)).earlierConversation
    expect(JSON.stringify(history)).not.toContain('compass')
    expect(history).not.toContainEqual(expect.objectContaining({ role: 'assistant' }))
    await word.dblclick()
    await r.button('Quote in chat').click()
    await r.label('Question for Codex').fill('Can I quote this here?')
    await r.button('Send question').click()
    await expect(r.page.locator('.toast')).toContainText('Avoid spoilers')
    expect((await lastQuestion(r)).question).toBe(request)
    const pages = Number((await r.pageCount().innerText()).split(' of ').at(-1))
    await r.go(pages)
    await r.ask('Now I have read it')
    expect((await lastQuestion(r)).references[0].text).toBe('compass')
    expect(JSON.stringify((await lastQuestion(r)).earlierConversation)).toContain('compass')
  })
}

test('limits both copies of the outline and answers derived from them', async ({ reader: r }) => {
  await r.pdf()
  await r.button('Ask Codex').click()
  await r.allowSpoilers()
  await r.button('Remove current page').click()
  await r.ask('Read the outline')
  expect((await lastQuestion(r)).contents).toContain('South jetty')
  expect((await r.audit()).at(-1).text).toContain('South jetty')
  await r.ask('Discuss the same outline')
  await avoidSpoilers(r)
  await r.ask('Read the outline')
  const { earlierConversation, contents } = await lastQuestion(r)
  expect(contents).toBe('1 · Harbor Almanac')
  expect((await r.audit()).at(-1)).toMatchObject({ text: contents, success: true })
  expect(earlierConversation).not.toContainEqual(expect.objectContaining({ role: 'assistant' }))
  await r.button('Book access').click()
  await r.page.getByRole('switch', { name: 'Search the open book' }).click()
  await r.page.keyboard.press('Escape')
  await r.ask('Read the outline')
  expect((await lastQuestion(r)).contents).toBeUndefined()
  expect((await r.audit()).at(-1)).toMatchObject({ success: false })
})

test('rechecks a saved search answer and replies that reused it after reflow', async ({
  reader: r,
}) => {
  await askAboutRoute(r, 'Search the opening')
  await r.button('Save answer to Notes').click()
  await r.button('Save').click()
  const book = (await r.shelf()).books.find((b) => b.title === 'Route')!
  const [saved] = await r.marks(book.id)
  expect(saved).toMatchObject({ page: 1, note: expect.stringContaining('compass') })
  expect(saved.citations ?? []).toEqual([])

  await r.restart()
  await r.size(810, 590)
  await r.open('Route')
  await r.go(1)
  await expect(compass(r)).not.toBeInViewport()
  await r.button('New chat').click()
  await r.button('Full access').click()
  // Isolate the note from page lookups and from the original chat.
  await r.button('Book access').click()
  await r.page.getByRole('switch', { name: 'Search the open book' }).click()
  await r.page.keyboard.press('Escape')
  const lookup = async () => {
    await r.ask('Recall my saved answer')
    const events = await r.audit()
    const question = events.findLastIndex((e) => e.type === 'question')
    expect(events[question].contents).toBeUndefined()
    expect(events[question].references).toEqual([])
    expect(events[question + 1].success).toBe(true)
    return {
      notes: JSON.parse(events[question + 1].text).notes,
      history: events[question].earlierConversation,
    }
  }
  const allowed = await lookup()
  expect(allowed.notes).toMatchObject([{ page: 1, text: expect.stringContaining('compass') }])
  await expect(r.page.locator('.chat-answer').last()).toContainText('compass')
  await avoidSpoilers(r)
  const limited = await lookup()
  expect(limited.notes).toEqual([])
  expect(JSON.stringify(limited.history)).not.toContain('compass')
  await r.go(Number((await r.pageCount().innerText()).split(' of ').at(-1)))
  const restored = await lookup()
  expect(restored.notes).toEqual(allowed.notes)
  expect(JSON.stringify(restored.history)).toContain('compass')
  expect(await r.marks(book.id)).toEqual([saved])
})

test('keeps moved artwork behind its original page limit across a restart', async ({
  reader: r,
}) => {
  await r.pdf()
  const book = (await r.shelf()).books.find((b) => b.title === 'Harbor Almanac')!
  await r.go(3)
  await r.button('Ask Codex').click()
  await r.button('Full access').click()
  await r.ask('Sketch the wave')
  const [before] = await r.marks(book.id)
  expect(before.page).toBe(3)
  expect(before.canvas).toBeDefined()
  await r.go(1)
  await r.allowSpoilers()
  await r.ask('Move to the rotated disk')
  const [moved] = await r.marks(book.id)
  expect(moved).toMatchObject({ page: 1, id: before.id, canvas: { key: before.canvas!.key } })
  await r.restart()
  await r.open(book.title)
  await r.go(1)
  await avoidSpoilers(r)
  await r.ask('Review my handwritten solution')
  expect((await lastQuestion(r)).savedNotes).toEqual([])
  expect(await lastNoteList(r)).toEqual([])
  await r.go(3)
  await r.ask('Review my handwritten solution')
  expect((await lastQuestion(r)).savedNotes[0].canvas).toContain('Wave height')
  expect((await r.audit()).at(-1)).toMatchObject({ success: true, hasImage: true })
  expect(await r.marks(book.id)).toEqual([moved])
})

test('keeps the first page anchor of a clipping that also shows the facing page', async ({
  reader: r,
}) => {
  await r.pdf()
  const book = (await r.shelf()).books.find((b) => b.title === 'Harbor Almanac')!
  await r.button('Reading settings').click()
  await r.button('Two pages').click()
  await r.page.keyboard.press('Escape')
  await expect(r.sheet(2)).toBeInViewport()
  const first = (await r.sheet(1).boundingBox())!
  const second = (await r.sheet(2).boundingBox())!
  await r.button('Select area').click()
  const mouse = r.page.mouse
  await mouse.move(first.x + 0.12 * first.width, first.y + 0.24 * first.height)
  await mouse.down()
  await mouse.move(second.x + 0.33 * second.width, second.y + 0.53 * second.height, { steps: 10 })
  await mouse.up()
  await r.button('Add note').click()
  await r.label('Note').fill('Compare the facing pages.')
  await r.button('Save').click()
  const [saved] = await r.marks(book.id)
  expect(saved).toMatchObject({
    page: 1,
    type: 'clip',
    image: expect.stringMatching(/^data:image/),
  })
  expect(saved.boxes?.map((b) => b.page).sort()).toEqual([1, 2])
  await r.button('Reading settings').click()
  await r.button('Single page').click()
  await r.page.keyboard.press('Escape')
  await r.restart()
  await r.open(book.title)
  await r.go(1)
  await r.button('Ask Codex').click()
  await r.button('Full access').click()
  await r.ask('Recall my saved answer')
  expect(await lastNoteList(r)).toEqual([])
  await r.go(2)
  await r.ask('Recall my saved answer')
  expect((await r.audit()).at(-1)).toMatchObject({
    success: true,
    text: expect.stringContaining(saved.note),
    hasImage: true,
  })
  expect(await r.marks(book.id)).toEqual([saved])
})

test('keeps a copied pre-upgrade answer within the same limits as Save to Notes', async ({
  reader: r,
}) => {
  await r.pdf()
  await r.button('Ask Codex').click()
  await r.ask('Start the original chat')
  const book = (await r.shelf()).books.find((b) => b.title === 'Harbor Almanac')!
  const answer = 'The survey lasted seven days.'
  await r.page.evaluate(
    async ({ bookId, answer }) => {
      const [chat] = await window.rillo.chats(bookId)
      const time = Date.now()
      const base = { bookId, chatId: chat.id }
      await window.rillo.saveMessage({
        ...base,
        id: crypto.randomUUID(),
        role: 'user',
        readAt: { page: 1 },
        text: 'How long did it last?',
        clips: [
          {
            page: 5,
            kind: 'page',
            label: 'Last page',
            text: 'The survey ended on the seventh day.',
          },
        ],
        time,
      })
      await window.rillo.saveMessage({
        ...base,
        id: crypto.randomUUID(),
        role: 'assistant',
        model: 'Original chat',
        text: answer,
        time: time + 1,
      })
    },
    { bookId: book.id, answer },
  )
  await r.restart()
  await r.open(book.title)
  await expect(r.page.locator('.chat-answer').last()).toContainText(answer)
  await r.page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: async (text: string) => {
        document.body.dataset.copied = text
      },
    })
  })
  await r.button('Copy answer').last().click()
  await r.button('Save answer to Notes').last().click()
  await r.label('Note page number').fill('1')
  await r.button('Save').click()
  await r.button('Close chat').click()
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  await r.button('Add page note').click()
  await r.label('Note').evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', document.body.dataset.copied!)
    el.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
    )
  })
  await expect(r.label('Note')).toContainText(answer)
  await r.button('Save').click()
  await expect.poll(async () => (await r.marks(book.id)).map((m) => m.page)).toEqual([1, 1])
  await r.button('Ask Codex').click()
  await r.button('New chat').click()
  await r.button('Full access').click()
  await r.ask('Recall my saved answer')
  expect(await lastNoteList(r)).toEqual([])
  await r.go(5)
  await r.ask('Recall my saved answer')
  expect((await lastNoteList(r)).map((m: { text: string }) => m.text)).toEqual([answer, answer])
})
