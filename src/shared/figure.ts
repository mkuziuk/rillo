// Only replay controls inside the same sandboxed document. Paths use child
// indices below the body. No selectors, keystrokes or text field contents.
export type FigureAction =
  | ['range' | 'number' | 'color' | 'select' | 'checkbox' | 'radio', number[], number]
  | ['click', number[], number, number]
  | ['drag', number[], number, number, number, number]

export const maxFigureActions = 256

const fraction = (n: unknown) => typeof n === 'number' && n >= 0 && n <= 1
export function validFigureAction(value: unknown): value is FigureAction {
  if (!Array.isArray(value)) return false
  const [kind, path, n, y] = value
  if (
    !Array.isArray(path) ||
    !path.length ||
    path.length > 32 ||
    !Array.from(path).every((i) => Number.isInteger(i) && i >= 0 && i < 65536)
  )
    return false
  if (kind === 'click') return value.length === 4 && fraction(n) && fraction(y)
  if (kind === 'drag')
    return (
      value.length === 6 && fraction(n) && fraction(y) && fraction(value[4]) && fraction(value[5])
    )
  if (value.length !== 3) return false
  if (kind === 'checkbox' || kind === 'radio') return n === 0 || n === 1
  if (kind === 'select') return Number.isInteger(n) && n >= 0 && n < 65536
  if (kind === 'color') return Number.isInteger(n) && n >= 0 && n <= 0xffffff
  return (kind === 'range' || kind === 'number') && Number.isFinite(n)
}

export function checkFigureState(state: FigureAction[]) {
  if (
    !Array.isArray(state) ||
    state.length > maxFigureActions ||
    !Array.from(state).every(validFigureAction)
  )
    throw new Error('Invalid canvas visual settings.')
}

// A continuous slider gesture can send hundreds of values. Keep its final
// value, but preserve the order of controls and button presses that use it.
export function recordFigureAction(state: FigureAction[], action: FigureAction) {
  const [kind, path] = action
  const last = state.at(-1)
  if (
    kind !== 'click' &&
    kind !== 'drag' &&
    last?.[0] === kind &&
    path.length === last[1].length &&
    path.every((index, i) => index === last[1][i])
  ) {
    state[state.length - 1] = action
  } else if (state.length < maxFigureActions) state.push(action)
  else return false
  return true
}
