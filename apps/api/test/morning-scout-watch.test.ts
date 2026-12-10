import { describe, expect, it } from 'vitest'
import { shouldWatchScoutErrors } from '../../../scripts/morning/scout-watch.mjs'

const run = (counts: Record<string, number> = {}) => {
  const full = { feed_errors: 0, fetch_errors: 0, model_errors: 0, delivery_errors: 0, storage_errors: 0, ...counts }
  const errors = full.feed_errors + full.fetch_errors + full.model_errors + full.delivery_errors + full.storage_errors
  return { counts: full, errors }
}

describe('morning report Scout error watch threshold', () => {
  it('mutes isolated model errors in a single run when other runs are clean', () => {
    expect(shouldWatchScoutErrors([run({ model_errors: 3 }), run(), run(), run()])).toBe(false)
    expect(shouldWatchScoutErrors([run({ model_errors: 1, delivery_errors: 3 }), run(), run(), run()])).toBe(false)
  })

  it('flags feed or storage errors immediately', () => {
    expect(shouldWatchScoutErrors([run({ feed_errors: 1 }), run(), run(), run()])).toBe(true)
    expect(shouldWatchScoutErrors([run({ storage_errors: 1 }), run(), run(), run()])).toBe(true)
  })

  it('flags repeated errors across runs or a high daily total', () => {
    expect(shouldWatchScoutErrors([run({ model_errors: 2 }), run({ model_errors: 2 }), run(), run()])).toBe(true)
    expect(shouldWatchScoutErrors([run({ model_errors: 5 }), run(), run(), run()])).toBe(true)
    expect(shouldWatchScoutErrors([run({ model_errors: 1 }), run({ model_errors: 1 }), run(), run()])).toBe(false)
  })
})
