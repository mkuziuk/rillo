import { errorMessage, titleFromName } from '../../shared/model'
import type { Book, FileInfo, Meta } from '../../shared/model'
import type { BookSource, PasswordRequest } from './types'
import { fixedImage } from './media'

// A PDF needs neither ZIP decoding nor the reflowable book parsers.
async function parse(
  info: FileInfo,
  metadata: boolean,
  signal?: AbortSignal,
  password?: PasswordRequest,
) {
  if (info.format === 'pdf') {
    const { pdfSource } = await import('./pdf')
    return pdfSource(info, password, metadata, signal)
  }
  const formats = await import('./formats')
  return formats.parse(info, metadata, signal)
}

function friendly(e: unknown, info: FileInfo) {
  const detail = errorMessage(e)
  if (/DRM|encrypted|encryption|protected|password/i.test(detail))
    return new Error('This edition is protected. Import an unlocked copy to read it in Rillo.')
  if (
    /Cannot read properties|is not a function|missing .*header|ZIP file|not a valid|XML parsing|Invalid PDF/i.test(
      detail,
    )
  )
    return new Error(
      'This ' +
        info.extension.toUpperCase() +
        ' file appears incomplete or damaged. Try downloading it again.',
    )
  return e
}
export async function readMetadata(info: FileInfo, signal?: AbortSignal): Promise<Meta> {
  try {
    const source = await parse(info, true, signal)
    if (source.kind === 'flow') {
      const { content, close } = source
      try {
        signal?.throwIfAborted()
        const { simpleMetadata, ebookMetadata } = await import('./flow')
        return content instanceof Document
          ? simpleMetadata(content, info)
          : await ebookMetadata(content, info)
      } finally {
        if (!(content instanceof Document)) content.destroy?.()
        close()
      }
    }
    try {
      signal?.throwIfAborted()
      const cover = await fixedImage(source, source.coverPage ?? 1, 840)
      return { ...source.meta, cover }
    } finally {
      source.dispose()
    }
  } catch (e) {
    // Passwords are requested only when the user opens a PDF. Never save them.
    if (info.format === 'pdf' && e instanceof Error && e.name === 'PasswordException')
      return { title: titleFromName(info.name), author: '' }
    throw friendly(e, info)
  }
}
export async function openSource(
  info: Book,
  password: PasswordRequest,
  signal?: AbortSignal,
): Promise<BookSource> {
  try {
    const source = await parse(info, false, signal, password)
    if (source.kind === 'fixed') return source
    const { flowSource } = await import('./flow')
    return await flowSource(info, source.content, source.close, signal)
  } catch (e) {
    throw friendly(e, info)
  }
}
