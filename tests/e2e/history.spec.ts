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

test('discusses a removed page only from permitted history and never as a live page', async ({
  reader: r,
}) => {
  const pdf = await PDFDocument.create()
  pdf.setTitle('Logbook')
  for (const word of ['Departure', 'Homecoming']) pdf.addPage().drawText(word)
  await writeFile(r.path('Logbook.pdf'), await pdf.save())
  pdf.addPage().drawText('A green lantern in the fog.')
  await writeFile(r.path('extended.pdf'), await pdf.save())
  await r.import(r.path('Logbook.pdf'))
  await r.open('Logbook')
  await r.button('Ask Codex').click()
  await r.allowSpoilers()
  await r.button('Full access').click()
  await r.ask('Append the temporary page')
  expect((await r.audit()).at(-1)).toMatchObject({
    success: false,
    text: expect.stringContaining('book changed'),
  })
  await expect(r.pageCount()).toHaveText('1 of 3')
  await r.go(3)
  await r.ask('Read the temporary page')
  await expect(r.page.locator('.chat-answer').last()).toContainText('green lantern')
  await r.button('Undo edit').click()
  await expect(r.pageCount()).toHaveText(/of 2$/)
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

for (const request of ['Read the opening', 'Search the opening']) {
  test(request + ' and recheck its quoted reply after reflow', async ({ reader: r }) => {
    const start = 'A sailor checked the tide at dawn. '.repeat(16)
    const path = await r.newDocument(
      'Charts. ' + start + 'Charts and a compass. ' + start.repeat(6),
      'Route.txt',
    )
    await r.import(path)
    await r.size(1440, 975)
    await r.open('Route')
    await r.button('Ask Codex').click()
    await r.allowSpoilers()
    await r.button('Remove current page').click()
    await r.ask(request)
    expect((await lastQuestion(r)).references).toEqual([])
    const original = (await r.audit()).at(-1).text
    expect(original).toContain('compass')
    if (request === 'Search the opening') expect(original.match(/\[p\. 1\]/g)).toHaveLength(2)
    const word = r.page.locator('.chat-answer strong').first()
    await expect(word).toHaveText('compass')
    await word.dblclick()
    await r.button('Quote in chat').click()
    await r.ask('Remember this')
    expect((await lastQuestion(r)).references[0].text).toBe('compass')

    await r.size(810, 590)
    await avoidSpoilers(r)
    await r.go(1)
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
