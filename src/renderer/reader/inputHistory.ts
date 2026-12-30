type Entry<T> = { text: string; value: T }

// Native textareas group keystrokes, and an Undo can cross several input
// events. Restore the ranges for the value the browser actually reinstated.
export class InputHistory<T> {
  private past: Entry<T>[] = []
  private future: Entry<T>[] = []

  change(before: string, value: T, after: string, type: string, edit: () => T): T {
    if (type === 'historyUndo' || type === 'historyRedo') {
      const redo = type === 'historyRedo'
      const from = redo ? this.future : this.past
      const to = redo ? this.past : this.future
      const index = from.findLastIndex((entry) => entry.text === after)
      if (index >= 0) {
        const [match, ...group] = from.splice(index)
        to.push({ text: before, value }, ...group.reverse())
        return match.value
      }
    }
    this.future = []
    this.past.push({ text: before, value })
    if (this.past.length > 100) this.past.shift()
    return edit()
  }
}
