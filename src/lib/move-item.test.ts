import { describe, expect, it } from 'vitest'
import { moveItem } from './move-item'

describe('moveItem', () => {
  it('moves an item to another index without changing the source', () => {
    const photos = ['a', 'b', 'c']
    expect(moveItem(photos, 2, 0)).toEqual(['c', 'a', 'b'])
    expect(moveItem(photos, 0, 2)).toEqual(['b', 'c', 'a'])
    expect(photos).toEqual(['a', 'b', 'c'])
  })

  it('returns the same array when there is nothing to do', () => {
    const photos = ['a', 'b']
    expect(moveItem(photos, 0, 0)).toBe(photos)
    expect(moveItem(photos, -1, 0)).toBe(photos)
    expect(moveItem(photos, 0, 5)).toBe(photos)
    expect(moveItem(photos, 1.5, 0)).toBe(photos)
  })
})
