import type { Locator } from '@playwright/test'
import { test, expect, type ReaderApp } from './app'

const redo = process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+y'

// Keep both clipboard and drag data inside this offscreen document.
function transfer(note: Locator, action: 'copy' | 'cut' | 'drag') {
  return note.evaluate((el, action) => {
    const data = new DataTransfer()
    const options = { bubbles: true, cancelable: true }
    if (action === 'drag') {
      const first = el.querySelector('.cm-line')!.getBoundingClientRect()
      const drag = {
        ...options,
        dataTransfer: data,
        clientX: first.left + 1,
        clientY: first.top + 6,
      }
      el.dispatchEvent(new DragEvent('dragstart', drag))
      el.dispatchEvent(new DragEvent('drop', drag))
      el.dispatchEvent(new DragEvent('dragend', drag))
    } else {
      el.dispatchEvent(new ClipboardEvent(action, { ...options, clipboardData: data }))
    }
    return { text: data.getData('text/plain'), types: data.types }
  }, action)
}

function paste(note: Locator, text: string) {
  return note.evaluate((el, text) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    el.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
    )
  }, text)
}

async function copySelection(block: Locator, text: string) {
  await expect(block).toContainText(text)
  await block.evaluate((el, text) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = node.textContent!.indexOf(text)
      if (start < 0) continue
      const selection = window.getSelection()!
      selection.setBaseAndExtent(node, start, node, start + text.length)
      el.dispatchEvent(
        new ClipboardEvent('copy', { bubbles: true, clipboardData: new DataTransfer() }),
      )
      selection.removeAllRanges()
      return
    }
    throw new Error('Missing passage')
  }, text)
}

async function laterPassage(r: ReaderApp) {
  await r.pdf()
  await r.go(5)
  await r.button('Ask Codex').click()
  await r.button('Preview current page').click()
  await copySelection(r.page.locator('.ref-body blockquote'), 'seventh day')
  await r.page.keyboard.press('Escape')
  await r.go(1)
  return (await r.shelf()).books.find((b) => b.title === 'Harbor Almanac')!
}

async function pasteAndRedo(field: Locator) {
  await field.focus()
  await paste(field, 'seventh day')
  // Synthetic paste events do not insert characters into native controls.
  await field.page().keyboard.insertText('seventh day')
  await field.press('ControlOrMeta+z')
  await expect(field).toHaveValue('')
  await field.press(redo)
  await expect(field).toHaveValue('seventh day')
}

test('keeps the later copy when deleting identical earlier text in a draft and canvas', async ({
  reader: r,
}) => {
  const book = await laterPassage(r)
  const words = 'seventh day'
  async function replaceFirst(field: Locator) {
    await field.press('ArrowRight')
    await paste(field, words)
    await r.page.keyboard.insertText(words)
    await expect(field).toHaveValue(words + words)
    await field.evaluate(
      (el: HTMLTextAreaElement, length) => el.setSelectionRange(0, length),
      words.length,
    )
    await field.press('Backspace')
    await expect(field).toHaveValue(words)
  }
  const draft = r.label('Question for Codex')
  await draft.fill(words)
  await replaceFirst(draft)
  await r.button('Send question').click()
  await expect(r.page.locator('.chat-question')).toContainText(words)
  const [chat] = await r.page.evaluate((id) => window.rillo.chats(id), book.id)
  const [question] = await r.page.evaluate((id) => window.rillo.history(id), chat.id)
  expect(question.sources).toEqual([{ page: 5 }])

  await r.button('Close chat').click()
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  await r.button('Add canvas note').click()
  await r.button('Text box').click()
  const board = r.page.locator('.drawing-board')
  await board.click({ position: { x: 240, y: 160 } })
  const label = r.label('Canvas text')
  await label.fill(words)
  await label.press('Enter')
  await board.press('Enter')
  await replaceFirst(label)
  await label.press('Enter')
  await r.button('Save').click()
  await expect(board).toHaveCount(0)
  const [mark] = await r.marks(book.id)
  expect(mark.canvas).toMatchObject({ label: words, origins: [{ sources: [{ page: 5 }] }] })
})

test('protects pasted questions through a draft restart, saving the answer and copying its question', async ({
  reader: r,
}) => {
  const book = await laterPassage(r)
  await pasteAndRedo(r.label('Question for Codex'))
  await r.restart()
  await r.open(book.title)
  await expect(r.label('Question for Codex')).toHaveValue('seventh day')
  await r.button('Send question').click()
  await r.button('Save answer to Notes').click()
  await r.button('Save').click()
  await expect
    .poll(() => r.marks(book.id))
    .toMatchObject([{ page: 1, question: 'seventh day', questionSources: [{ page: 5 }] }])
  await r.button('Close chat').click()
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  await r.button('Read note on page 1').click()
  await copySelection(r.page.locator('.note-source p'), 'seventh')
  await r.button('Done').click()
  await r.button('Add page note').click()
  await paste(r.label('Note'), 'seventh')
  await r.button('Save').click()
  await expect(r.label('Note')).toHaveCount(0)
  const copy = (await r.marks(book.id)).find((m) => !m.answerId)
  expect(copy?.textSources?.[0].sources).toEqual([{ page: 5 }])
  await r.button('Ask Codex').click()
  await r.button('Full access').click()
  await r.ask('Review my handwritten solution')
  const audit = await r.audit()
  expect(
    JSON.stringify(audit.findLast((event) => event.type === 'question').earlierConversation),
  ).not.toContain('seventh')
  expect(JSON.parse(audit.at(-1).text).notes).toEqual([])
  await r.go(5)
  await r.ask('Review my handwritten solution')
  expect(JSON.parse((await r.audit()).at(-1).text).notes).toHaveLength(2)
})

test('captures the draft page of new ink and restores pasted label sources on native Redo', async ({
  reader: r,
}) => {
  const book = await laterPassage(r)
  await r.button('Close chat').click()
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  await r.button('Add canvas note').click()
  const page = r.label('Note page number')
  await page.fill('5')
  const board = r.page.locator('.drawing-board')
  await board.click({ position: { x: 120, y: 170 } })
  await page.fill('1')
  await r.button('Text box').click()
  await board.click({ position: { x: 240, y: 160 } })
  await pasteAndRedo(r.label('Canvas text'))
  await r.label('Canvas text').press('Enter')
  await r.button('Save').click()
  await expect(board).toHaveCount(0)
  const [mark] = await r.marks(book.id)
  expect(mark.page).toBe(1)
  expect(mark.canvas?.description).toContain('seventh day')
  expect(
    await r.page.evaluate(({ book, id, key }) => window.rillo.getCanvas(book, id, key), {
      book: book.id,
      id: mark.id,
      key: mark.canvas!.key,
    }),
  ).toMatchObject([{ type: 'pen' }, { type: 'text' }])
  expect(mark.canvas?.origins).toEqual([{ sources: [{ page: 5 }] }])
})

for (const action of ['cut and paste', 'drag and drop']) {
  test(`keeps independent Markdown sources through ${action}, Undo, Redo and deletion`, async ({
    reader: r,
  }) => {
    await r.pdf()
    const book = (await r.shelf()).books.find((b) => b.title === 'Harbor Almanac')!
    await r.button('Table of contents').click()
    await r.button('Notes').click()
    await r.button('Add page note').click()
    const note = r.label('Note')
    const page = r.label('Note page number')
    const early = 'Try $a^2$.\n'
    const late = 'Solution: 7 days.\n'
    await r.page.keyboard.insertText('Elsewhere.\n' + early)
    await page.fill('5')
    await page.press('Enter')
    await r.page.keyboard.insertText(late)
    await page.fill('1')
    await page.press('Enter')
    await note.press('Shift+ArrowUp')
    const previousCopy = action === 'drag and drop' ? await transfer(note, 'copy') : undefined
    await note.press('Shift+ArrowUp')

    const moved = await transfer(note, action === 'cut and paste' ? 'cut' : 'drag')
    expect(moved).toEqual({ text: early + late, types: ['text/plain'] })
    if (action === 'cut and paste') {
      await note.press('ControlOrMeta+a')
      await note.press('ArrowLeft')
      await paste(note, moved.text)
    }
    await note.press('ControlOrMeta+z')
    await expect(note.locator('.cm-line').first()).toHaveText('Elsewhere.')
    await note.press(redo)
    await r.button('Save').click()
    await expect(r.button('Read note on page 1')).toBeVisible()
    const [mixed] = await r.marks(book.id)
    expect(mixed.note).toBe(early + late + 'Elsewhere.\n')
    expect(mixed.textSources?.map((row) => row.sources)).toEqual([
      [{ page: 1 }],
      [{ page: 5 }],
      [{ page: 1 }],
    ])

    await r.button('Read note on page 1').click()
    await r.button('Edit').click()
    await note.press('ArrowDown')
    await note.press('Home')
    await note.press('Shift+End')
    // Both adjacent deletions belong to one CodeMirror history event.
    await note.evaluate((el) => {
      for (let i = 0; i < 2; i++)
        el.dispatchEvent(
          new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Delete' }),
        )
    })
    await expect(note.locator('.cm-line').nth(1)).toHaveText('Elsewhere.')
    await note.press('ControlOrMeta+z')
    await expect(note.locator('.cm-line').nth(1)).toHaveText(late.trim())
    await note.press(redo)
    await r.button('Save').click()
    await expect(note).toHaveCount(0)
    const [clean] = await r.marks(book.id)
    expect(clean.note).toBe(early + 'Elsewhere.\n')
    expect(clean.textSources?.flatMap((row) => row.sources)).toEqual([{ page: 1 }])

    // A drag leaves the earlier clipboard copy intact, including its sources.
    if (previousCopy) {
      expect(previousCopy).toEqual({ text: late, types: ['text/plain'] })
      await r.button('Add page note').click()
      await paste(note, previousCopy.text)
      await r.button('Save').click()
      await expect(note).toHaveCount(0)
      const other = (await r.marks(book.id)).find((m) => m.note === late)
      expect(other?.textSources?.flatMap((row) => row.sources)).toEqual([{ page: 5 }])
    }
    await r.button('Ask Codex').click()
    await r.button('Full access').click()
    await r.ask('Review my handwritten solution')
    expect(JSON.parse((await r.audit()).at(-1).text).notes).toMatchObject([
      { page: 1, text: clean.note },
    ])
  })
}

test('saves the new source when identical Markdown replaces an earlier passage', async ({
  reader: r,
}) => {
  const book = await laterPassage(r)
  await r.button('Close chat').click()
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  await r.button('Add page note').click()
  const note = r.label('Note')
  await r.page.keyboard.insertText('seventh day')
  await r.button('Save').click()
  await r.button('Read note on page 1').click()
  await r.button('Edit').click()
  await note.press('ControlOrMeta+a')
  await paste(note, 'seventh day')
  await r.button('Read').click()
  await r.button('Save').click()
  await expect(note).toHaveCount(0)
  expect(await r.marks(book.id)).toMatchObject([
    { note: 'seventh day', page: 1, textSources: [{ start: 0, end: 11, sources: [{ page: 5 }] }] },
  ])
})
