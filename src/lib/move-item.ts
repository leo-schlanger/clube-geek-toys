/**
 * Moves the item at `from` so it lands at `to`.
 * Same index or an index outside the list returns the same array.
 */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  if (
    from === to ||
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to < 0 ||
    from >= items.length ||
    to >= items.length
  ) {
    return items as T[]
  }
  const next = items.slice()
  const [item] = next.splice(from, 1)
  if (item === undefined) return items as T[]
  next.splice(to, 0, item)
  return next
}
