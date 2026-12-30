import type { Locator } from '@playwright/test'
import { test, expect } from './app'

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
