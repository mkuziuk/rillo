import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type ChangeEvent,
} from 'react'
import type { ChatDraft, ChatOptions, TextSources } from '../../shared/model'
import { markdownCopy, pastedMarkdown, rememberMarkdown } from '../reader/copied'
import { InputHistory } from '../reader/inputHistory'
import { editTextSources } from '../reader/noteEdits'
import { useApp } from '../state'

const empty: ChatDraft = { text: '', sharePage: true }

// Keep the draft and conversation options across restarts without silently
// sharing a file, screenshot or selection when the reader returns.
export function useDraft(bookId: string) {
  const { error } = useApp()
  const chat = useRef('')
  const saved = useRef(empty)
  const [draft, setDraft] = useState(empty)
  const current = useRef(empty)
  const history = useRef(new InputHistory<TextSources>())
  const paste = useRef<{ text: string; start: number; end: number } | undefined>(undefined)
  const timer = useRef<number | undefined>(undefined)
  const flush = useCallback(() => {
    clearTimeout(timer.current)
    if (!chat.current || current.current === saved.current) return
    const next = current.current
    saved.current = next
    void window.rillo.saveChatDraft(bookId, chat.current, next).catch(error)
  }, [bookId, error])
  useEffect(() => {
    window.addEventListener('beforeunload', flush)
    return () => {
      window.removeEventListener('beforeunload', flush)
      flush()
    }
  }, [flush])
  const restore = useCallback((id: string, value: ChatDraft = empty) => {
    clearTimeout(timer.current)
    history.current = new InputHistory()
    paste.current = undefined
    chat.current = id
    saved.current = current.current = value
    setDraft(value)
  }, [])
  const change = (patch: Partial<ChatDraft>) => {
    current.current = { ...current.current, ...patch }
    setDraft(current.current)
    clearTimeout(timer.current)
    if (!current.current.text || patch.sharePage !== undefined || patch.options) flush()
    else timer.current = window.setTimeout(flush, 240)
  }
  function onCopy({ currentTarget: field }: ClipboardEvent<HTMLTextAreaElement>) {
    const { selectionStart: start, selectionEnd: end, value } = field
    if (start !== end)
      rememberMarkdown(
        markdownCopy(bookId, value.slice(start, end), current.current.textSources ?? [], start),
      )
  }
  function onPaste({ clipboardData, currentTarget: field }: ClipboardEvent<HTMLTextAreaElement>) {
    if (clipboardData.files.length) return
    paste.current = {
      text: clipboardData.getData('text/plain').replaceAll('\r\n', '\n'),
      start: field.selectionStart,
      end: field.selectionEnd,
    }
  }
  function onChange({ currentTarget: field, nativeEvent }: ChangeEvent<HTMLTextAreaElement>) {
    const { text: before, textSources: old = [] } = current.current
    const text = field.value
    const input = paste.current
    paste.current = undefined
    const ranges = history.current.change(
      before,
      old,
      text,
      (nativeEvent as InputEvent).inputType,
      () => {
        const copied = input && pastedMarkdown(bookId, input.text)
        if (!old.length && !copied) return []
        const exact =
          input && text === before.slice(0, input.start) + input.text + before.slice(input.end)
        return editTextSources(
          before,
          old,
          text,
          copied?.sources ?? [],
          exact ? { start: input.start, end: input.end, pasted: copied?.ranges } : undefined,
        ).filter((range) => range.sources.length)
      },
    )
    change({ text, textSources: ranges.length ? ranges : undefined })
  }
  return {
    flush,
    restore,
    options: draft.options,
    setOptions: (options: ChatOptions) => change({ options }),
    value: draft.text,
    textSources: draft.textSources,
    input: { onChange, onPaste, onCopy, onCut: onCopy },
    clear: (submitted: string) => {
      if (current.current.text !== submitted) return
      history.current = new InputHistory()
      paste.current = undefined
      change({ text: '', textSources: undefined })
    },
    sharePage: draft.sharePage,
    setSharePage: (sharePage: boolean) => change({ sharePage }),
  }
}
