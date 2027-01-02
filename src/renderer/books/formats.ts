import type { FileInfo } from '../../shared/model'
import type { Ebook, FixedSource } from './types'
import { fetchBook } from './media'
import { unzip, type ZipContents } from './archive'
import { epubRanges } from './epubRanges'
import { prefetchPictures } from './epubPictures'
import { makeEbook, plainDocument, simpleDocument } from './flow'
import { isPalmDoc, palmText, tcrText } from './text'
import { zippedDocument } from './collections'
import { plateEdition } from './plates'
import { archiveSource, cbzSource, djvuSource, pictureSource } from './images'

type Parsed = FixedSource | { kind: 'flow'; content: Ebook | Document; close: () => void }

export async function parse(
  info: FileInfo,
  metadata: boolean,
  signal?: AbortSignal,
): Promise<Parsed> {
  const ranges = await epubRanges(info, metadata, signal)
  if (ranges) return parseEbook(await unzip(ranges, !metadata), info, metadata, signal)
  const file = await fetchBook(info, signal)
  signal?.throwIfAborted()
  if (info.format === 'djvu') return djvuSource(file, info)
  if (info.format === 'image' && ['tif', 'tiff'].includes(info.extension)) {
    const { tiffSource } = await import('./tiff')
    return tiffSource(file, info)
  }
  if (info.format === 'image')
    return pictureSource([{ name: info.name, load: async () => file }], info)
  if (!info.packed && ['text', 'html', 'markdown', 'word', 'rich'].includes(info.format))
    return { kind: 'flow', content: await simpleDocument(file, info), close: () => {} }
  const magic = new Uint8Array(await file.slice(0, 80).arrayBuffer())
  if (
    info.extension === 'tcr' ||
    isPalmDoc(magic) ||
    (info.extension === 'pdb' && new TextDecoder().decode(magic.subarray(60, 68)) !== 'BOOKMOBI')
  ) {
    if (file.size > 64 * 1024 * 1024) throw new Error('This legacy book is too large to open.')
    const bytes = new Uint8Array(await file.arrayBuffer())
    const { text, title } =
      info.extension === 'tcr' ? { text: tcrText(bytes), title: '' } : palmText(bytes)
    if (!text.trim()) throw new Error('No readable text in this book.')
    const doc = plainDocument(text)
    if (title) doc.title = title
    return { kind: 'flow', content: doc, close: () => {} }
  }
  let zip: ZipContents | undefined
  try {
    if (magic[0] === 80 && magic[1] === 75)
      zip = await unzip(file, !metadata && info.format === 'ebook')
    if (
      zip &&
      (info.extension === 'fb3' ||
        (info.format === 'zip' &&
          zip.files.has('[Content_Types].xml') &&
          zip.files.has('fb3/body.xml')))
    ) {
      const { fictionBook3 } = await import('./fictionbook')
      const ebook = await fictionBook3(zip)
      return { kind: 'flow', content: ebook, close: zip.close }
    }
    if (
      info.packed ||
      info.format === 'comic' ||
      (info.format === 'zip' &&
        zip &&
        !zip.files.has('META-INF/container.xml') &&
        !zip.loader.entries.some((e) => /\.fb2$/i.test(e.filename)))
    ) {
      if (zip && (info.packed || info.format === 'zip')) {
        const ebook = await zippedDocument(zip, info)
        if (ebook) return { kind: 'flow', content: ebook, close: zip.close }
      }
      return zip ? await cbzSource(zip, info) : await archiveSource(file, info)
    }
    if (zip && !metadata) zip = prefetchPictures(zip, file, signal)
    return parseEbook(zip ?? file, info, metadata, signal)
  } catch (e) {
    zip?.close()
    throw e
  }
}

async function parseEbook(
  input: File | ZipContents,
  info: FileInfo,
  metadata: boolean,
  signal?: AbortSignal,
): Promise<Parsed> {
  const close = input instanceof File ? () => {} : input.close
  let ebook: Ebook | undefined
  try {
    ebook = await makeEbook(input)
    signal?.throwIfAborted()
    if (!metadata || !ebook.getCover) {
      const fixed = await plateEdition(ebook, info, close, signal)
      if (fixed) return fixed
    }
    return { kind: 'flow', content: ebook, close }
  } catch (e) {
    ebook?.destroy?.()
    close()
    throw e
  }
}
