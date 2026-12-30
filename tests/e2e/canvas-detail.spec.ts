import { expect, test } from './app'

test.use({ starterBooks: false })

test('a rasterized detail of the original ink survives removal of a later picture', async ({
  reader: r,
}) => {
  await r.pdf()
  const { id } = (await r.shelf()).books[0]
  const attachCanvas = async () => {
    await r.button('Add a reference').click()
    await r.page.locator('.add-context > button').filter({ hasText: 'Notes & bookmarks' }).click()
    await r.page.locator('.attach-marks button').first().click()
  }
  await r.button('Table of contents').click()
  await r.button('Notes').click()
  await r.button('Add canvas note').click()
  const board = r.page.locator('.drawing-board')
  await board.hover()
  await r.drag(board, board, 0.1, 0.3)
  await r.button('Save').click()
  await expect(r.button('Read note on page 1')).toBeVisible()
  await r.button('Ask Codex').click()
  await r.button('Full access').click()
  await r.allowSpoilers()
  await r.go(5)
  await r.button('Page zoom').click()
  await r.menu('Rotate page right').click()
  await expect(r.sheet(5)).toHaveAttribute('data-rotation', '90')
  await r.attachPageImage()
  await attachCanvas()
  await r.ask('Use the supplied picture')
  await r.ask('Crop the last-page picture')
  expect((await r.marks(id))[0].canvas!.origins).toEqual([
    { items: [0], sources: [{ page: 1 }] },
    { items: [1], sources: [{ page: 5 }] },
  ])
  await r.go(1)
  await attachCanvas()
  await r.page.locator('.composer .ref-button').click()
  await r.button('Enlarge reference').click()
  // Keep the left-hand ink in view, clear of the picture at the right.
  await r.button('Zoom into image').click()
  await r.button('Zoom into image').click()
  for (let i = 0; i < 4; i++) await r.page.keyboard.press('ArrowLeft')
  await r.button('Ask about detail').click()
  await r.button('Remove Canvas · p. 1').click()
  const ref = r.page.locator('.composer .ref-button')
  await expect(ref).toHaveText('Detail · p. 1')
  const hasInk = await ref.locator('img').evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.drawImage(img, 0, 0, 300, 150)
    return ctx.getImageData(0, 0, 300, 150).data.some((value, i) => i % 4 === 0 && value < 100)
  })
  expect(hasInk).toBe(true)
  await r.ask('Use the supplied picture')
  const [chat] = await r.page.evaluate((id) => window.rillo.chats(id), id)
  const history = await r.page.evaluate((id) => window.rillo.history(id), chat.id)
  const detail = history.at(-2)!.clips![0]
  expect(detail).toMatchObject({ text: '', sources: [{ page: 1 }], imageSources: [{ page: 1 }] })
  expect(detail.markId).toBeUndefined()
  expect(detail.canvasPreview).toBeUndefined()
  await r.ask('Delete the last-page picture')
  const [restored] = await r.marks(id)
  expect(restored.canvas!.description).toContain('#2 image')
  expect(restored.canvas!.origins).toEqual([{ sources: [{ page: 1 }] }])
  await r.button('Book access').click()
  await r.page.getByRole('switch', { name: 'Avoid spoilers' }).click()
  await r.page.keyboard.press('Escape')
  await r.ask('Review my handwritten solution')
  expect((await r.audit()).at(-1)).toMatchObject({ success: true, hasImage: true })
})
