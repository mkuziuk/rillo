import { test, expect } from './app'
import { makePdf } from '../fixtures/books'

test('keeps distant math notes searchable and reachable by keyboard', async ({ reader: r }) => {
  await r.import(await makePdf(r.path('Notes.pdf')))
  const book = (await r.shelf()).books.find((b) => b.title === 'Harbor Almanac')!
  await r.page.evaluate(async (bookId) => {
    for (let i = 0; i < 20; i++)
      await window.rillo.putMark({
        bookId,
        id: crypto.randomUUID(),
        created: Date.now() + i,
        page: i === 19 ? 5 : 1,
        type: 'note',
        color: 'yellow',
        chapter: '',
        quote: '',
        note: 'Power $x^{' + i + '}$',
      })
  }, book.id)
  await r.open(book.title)
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  await r.label('Search notes').press('Shift+Enter')
  await expect(r.pageCount()).toHaveText('5 of 5')
  const previews = r.page.locator('.saved-note')
  await expect(previews.locator('math')).toHaveCount(20)
  await r.button('Previous page').click()
  await expect(r.sheet(4)).toBeVisible()
  await r.page.locator('.saved-main').last().focus()
  await r.page.keyboard.press('Tab')
  await expect(previews.last()).toBeFocused()
  await expect(previews.last().locator('.katex')).toBeInViewport()
  await r.label('Search notes').fill('x^{19}')
  await expect(previews).toHaveCount(1)
  await expect(previews).toHaveAccessibleName('Read note on page 5')
  await previews.press('Tab')
  await expect(r.button('Annotation options')).toBeFocused()
  await r.page.keyboard.press('ArrowDown')
  await r.menu('Read note').click()
  await expect(r.page.locator('.note-reading annotation')).toHaveText('x^{19}')
})

test('applies the saved note width and height in Edit, Read and Canvas', async ({ reader: r }) => {
  const size = () =>
    r.page.locator('.note-editor').evaluate((node) => [node.clientWidth, node.clientHeight])
  await r.size(1200, 980)
  await r.pdf()
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  await r.button('Add page note').click()
  expect(await size()).toEqual([704, 792])
  await r.button('Cancel').click()
  await r.button('Add canvas note').click()
  expect(await size()).toEqual([1050, 800])
  await r.button('Cancel').click()
  await r.button('Close sidebar').click()

  await r.button('Settings').click()
  const wider = r.button('Increase note width')
  const shorter = r.button('Decrease note height')
  await wider.click()
  await shorter.click()
  await expect(r.label('Note width')).toHaveText('101%')
  await expect(r.label('Note height')).toHaveText('99%')
  for (let i = 1; i < 10; i++) {
    await wider.click()
    await shorter.click()
  }
  await expect(wider).toBeDisabled()
  await expect(shorter).toBeDisabled()
  await r.restart()
  await r.size(1200, 980)
  await r.open('The Great Gatsby')
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  await r.button('Add page note').click()
  expect(await size()).toEqual([774, 713])
  await r.label('Note').fill('Revisit $x^2$.')
  await r.button('Read').click()
  expect(await size()).toEqual([774, 713])
  await r.button('Canvas').click()
  expect(await size()).toEqual([1155, 720])
  await r.page.getByRole('application', { name: 'Drawing canvas' }).click()
  await r.button('Read').click()
  await expect(r.button('Edit canvas')).toBeVisible()
  expect(await size()).toEqual([1155, 720])
  await r.button('Save').click()
  await r.page.locator('.saved-note').click()
  expect(await size()).toEqual([1155, 720])
  await r.button('Edit').click()
  expect(await size()).toEqual([774, 713])
  await r.size(760, 540)
  await expect.poll(size).toEqual([736, 428])
  await r.button('Read').click()
  expect(await size()).toEqual([736, 428])
  await r.button('Edit canvas').click()
  expect(await size()).toEqual([736, 428])
  await expect(r.page.locator('.note-editor')).toBeInViewport({ ratio: 1 })
  await expect(r.button('Save')).toBeInViewport()
  await r.button('Cancel').click()
  await r.button('Close sidebar').click()
  await r.button('Settings').click()
  await r.button('Reset note width').click()
  await expect(r.label('Note width')).toHaveText('100%')
  await expect(r.label('Note height')).toHaveText('90%')
  await r.button('Reset note height').click()
  await expect(r.label('Note height')).toHaveText('100%')
})

test('keeps the smallest note usable at maximum app scale', async ({ reader: r }) => {
  await r.open('Moby Dick')
  await r.button('Settings').click()
  await r.page.getByRole('switch', { name: 'Tablet writing' }).click()
  for (let i = 0; i < 10; i++) {
    await r.button('Decrease note width').click()
    await r.button('Decrease note height').click()
  }
  await r.page.keyboard.press('Escape')
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  await r.button('Add page note').click()
  await r.size(760, 540)
  for (let i = 0; i < 5; i++) await r.page.keyboard.press('Control+=')
  await expect.poll(() => r.page.evaluate(() => innerWidth)).toBe(Math.round(760 / 1.5))
  const tools = r.page.getByRole('group', { name: 'Markdown formatting' })
  expect(await tools.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await expect(r.button('Formula')).toBeInViewport({ ratio: 1 })
  await expect(r.button('Write on tablet')).toBeInViewport({ ratio: 1 })
  await r.button('Canvas').click()
  await expect(r.page.getByRole('group', { name: 'Canvas tools' })).toBeInViewport({ ratio: 1 })
  await r.button('Edit').click()
  await r.label('Note').fill('Revisit $x^2$.')
  await expect(r.button('Save')).toBeInViewport({ ratio: 1 })
  await r.button('Save').click()
  await expect(r.page.locator('.note-editor')).toHaveCount(0)
})

test('typesets the Codex partition proof in a narrow chat and keeps wide math scrollable', async ({
  reader: r,
}) => {
  const p = r.page
  await r.size(1000, 950)
  await r.pdf()
  await r.button('Reading settings').click()
  await r.button('Dusk').click()
  await p.keyboard.press('Escape')
  await r.button('Ask Codex').click()
  await r.allowSpoilers()
  await r.ask('Refine the partitions')
  const reply = p.locator('.chat-answer')
  await expect(reply.locator('.katex-error')).toHaveCount(0)
  await expect(reply.locator('.katex-display')).toHaveCount(6)
  await expect(reply.locator('math')).toHaveCount(8)
  await expect(reply.locator('annotation').nth(2)).toContainText(String.raw`\{J\in\mathcal`)
  await expect(reply.locator('annotation').nth(4)).toContainText(String.raw`\begin{aligned}`)
  await expect(r.button('Go to cited page 2')).toBeVisible()
  await p.evaluate(() => document.fonts.ready)
  const wide = reply.locator('.katex-display').last()
  expect(await wide.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeGreaterThan(45)
  expect(await reply.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThan(2)
  expect(
    await wide.evaluate(
      (e) => e.firstElementChild!.getBoundingClientRect().left - e.getBoundingClientRect().left,
    ),
  ).toBeGreaterThanOrEqual(0)
  await reply.locator('.katex-display').nth(2).scrollIntoViewIfNeeded()
  await wide.click()
  const enlarged = p.getByRole('region', { name: 'Enlarged equation' })
  await expect(enlarged).toBeVisible()
  await expect(enlarged.locator('annotation')).toHaveText(
    (await wide.locator('annotation').textContent())!,
  )
  // Isolate copy verification from the computer's clipboard.
  await p.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: async (text: string) => {
        document.body.dataset.copiedMath = text
      },
    })
  })
  await r.button('Copy LaTeX').click()
  await expect(p.locator('body')).toHaveAttribute(
    'data-copied-math',
    (await wide.locator('annotation').textContent())!.trim(),
  )
  await p.keyboard.press('Escape')
  await expect(enlarged).toHaveCount(0)
  await r.button('Go to cited page 2').click()
  await expect(r.sheet(2)).toBeVisible()
  await r.go(1)
  await r.button('Close sidebar').click()
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  await r.button('Add page note').click()
  await r.label('Note').evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', document.body.dataset.copiedMath!)
    el.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
    )
  })
  await r.button('Save').click()
  await expect(r.button('Read note on page 1')).toBeVisible()
  const book = (await r.shelf()).books.find((b) => b.title === 'Harbor Almanac')!
  const [note] = await r.marks(book.id)
  expect(note.textSources?.[0].sources[0].page).toBeGreaterThanOrEqual(2)
})

test('previews Markdown drafts, keeps selections, saves from Read and exports the original source', async ({
  reader: r,
}) => {
  const { readFile } = await import('node:fs/promises')
  const p = r.page
  await r.pdf()
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  await r.button('Add page note').click()
  const input = r.label('Note')
  const read = p.locator('.note-reading')
  await expect(r.button('Edit')).toHaveAttribute('aria-pressed', 'true')
  await expect(input).toBeFocused()
  const source =
    [
      '# A finer partition',
      'Look at adjacent intervals.  \nKeep the endpoint fixed.',
      '> Each piece has the same measure.',
      '- [x] Revisit the definition\n- [ ] Check the proof',
      '| Box | Length |\n| --- | --- |\n| First | $b-a$ |',
      String.raw`\[\sum_{j=1}^n |I_j| = |I|\]`,
      '```math\nx^2 + y^2\n```',
      'A [reference](https://example.com) with `inline code`.',
      '    a literal \\(x\\)',
      '![external](https://invalid.invalid/never.png) [unsafe](javascript:alert(0))',
    ].join('\n\n') + '\n'
  await p.keyboard.insertText(source)
  await expect(input.locator('.cm-line').filter({ hasText: 'adjacent' })).toHaveCount(1)
  await p.keyboard.press('Meta+ArrowUp')
  await p.keyboard.press('ArrowDown')
  await p.keyboard.press('ArrowDown')
  await p.keyboard.press('Home')
  for (let n = 0; n < 8; n++) await p.keyboard.press('ArrowRight')
  for (let n = 0; n < 8; n++) await p.keyboard.press('Shift+ArrowRight')
  expect(await p.evaluate(() => window.getSelection()?.toString())).toBe('adjacent')
  await r.button('Bold').click()
  const markdown = source.replace('adjacent', '**adjacent**')
  await expect(input).toContainText('**adjacent**')
  await r.button('Read').click()
  await expect(r.button('Read')).toHaveAttribute('aria-pressed', 'true')
  await expect(read).toBeFocused()
  await expect(read.locator('h1')).toHaveText('A finer partition')
  await expect(read.locator('strong')).toHaveText('adjacent')
  await expect(read.locator('blockquote')).toHaveText('Each piece has the same measure.')
  await expect(read.locator('input:checked')).toHaveCount(1)
  await expect(read.locator('table tr')).toHaveCount(2)
  await expect(read.locator('.katex')).toHaveCount(3)
  await expect(read.locator('.katex-display')).toHaveCount(2)
  await expect(read.locator('pre code')).toContainText(String.raw`a literal \(x\)`)
  await expect(read.locator('a')).toHaveCount(1)
  await expect(read.locator('img')).toHaveCount(0)
  await p.keyboard.press('Meta+e')
  await expect(input).toBeFocused()
  await expect(input).toContainText('**adjacent**')
  expect(await p.evaluate(() => window.getSelection()?.toString())).toBe('adjacent')
  await p.keyboard.press('Meta+i')
  await expect(input).toContainText('**_adjacent_**')
  await p.keyboard.press('Meta+i')
  await expect(input).toContainText('**adjacent**')
  await r.button('Highlight mint').click()
  await r.button('Read').click()
  await p.keyboard.press('Meta+Enter')
  await expect(p.locator('.saved-note h1')).toHaveText('A finer partition')
  await expect(p.locator('.saved-note .katex-display')).toHaveCount(2)
  await expect(p.locator('.saved-note pre code')).toContainText(String.raw`a literal \(x\)`)
  await expect(p.locator('.saved-note button, .saved-note a, .saved-note input')).toHaveCount(0)
  const out = r.path('Notes.md')
  await r.saveTo(out)
  await r.button('Export').click()
  await expect.poll(() => readFile(out, 'utf8').catch(() => undefined)).toContain(markdown)
  await r.restart()
  await r.open('Harbor Almanac')
  await expect(r.button('Notes')).toHaveAttribute('aria-pressed', 'true')
  await r.button('Read note on page 1').click()
  await expect(r.page.locator('.note-reading h1')).toHaveText('A finer partition')
  await r.button('Edit').click()
  await expect(r.label('Note').locator('.md-strong')).toContainText('adjacent')
  await expect(r.button('Highlight mint')).toHaveAttribute('aria-pressed', 'true')
  await r.label('Note').fill('Some unsaved work')
  await r.page.keyboard.press('Escape')
  await expect(r.button('Discard changes')).toBeVisible()
  await r.page.locator('.confirm .toned').click()
  await expect(r.label('Note')).toContainText('Some unsaved work')
  await r.page.keyboard.press('Escape')
  await r.button('Discard changes').click()
  await r.button('Read note on page 1').click()
  await expect(r.page.locator('.note-reading h1')).toHaveText('A finer partition')
  await r.button('Done').click()
})

test('opens a saved Codex proof in Read mode with formulas and live page links, even after restart', async ({
  reader: r,
}) => {
  await r.size(850, 570)
  await r.pdf()
  await r.button('Reading settings').click()
  await r.button('Night').click()
  await r.page.keyboard.press('Escape')
  await r.button('Ask Codex').click()
  await r.allowSpoilers()
  await r.ask('Refine the partitions')
  await r.button('Save answer to Notes').click()
  await expect(r.label('Note').locator('annotation').nth(4)).toContainText(
    String.raw`\begin{aligned}`,
  )
  await r.button('Read').click()
  await expect(r.page.locator('.note-reading .katex-display')).toHaveCount(6)
  await expect(r.button('Save')).toBeInViewport()
  await r.button('Save').click()
  await expect(r.button('Edit saved answer')).toBeVisible()
  await r.restart()
  await r.open('Harbor Almanac')
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  await r.button('Read note on page 2').click()
  const read = r.page.locator('.note-reading')
  await expect(read.locator('math')).toHaveCount(8)
  await expect(read.locator('.katex-error')).toHaveCount(0)
  await read.getByRole('button', { name: 'Go to cited page 2' }).click()
  await expect(r.sheet(2)).toBeVisible()
  await expect(r.button('Close chat')).toBeVisible()
  await expect(r.page.locator('.chat-answer math')).toHaveCount(8)
})
