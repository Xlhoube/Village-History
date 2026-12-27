import { describe, expect, it } from 'vitest'
import { GAME_UPDATES, getLatestUpdateId, getUnseenUpdates } from '../data/updates'

describe('updates changelog helper', () => {
  it('returns all updates when no update has been seen yet', () => {
    expect(getUnseenUpdates(null)).toEqual(GAME_UPDATES)
  })

  it('returns an empty list when the player has seen the latest update', () => {
    expect(getUnseenUpdates(getLatestUpdateId())).toEqual([])
  })

  it('returns only updates newer than the last seen id', () => {
    const unseen = getUnseenUpdates(GAME_UPDATES[2].id)
    expect(unseen).toEqual([GAME_UPDATES[0], GAME_UPDATES[1]])
  })

  it('returns all updates when the last seen id does not exist', () => {
    expect(getUnseenUpdates('non-existent-id')).toEqual(GAME_UPDATES)
  })
})
