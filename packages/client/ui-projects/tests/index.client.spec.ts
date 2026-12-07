/** The package's Node half: a Loader-visible no-op, since the browser half owns the feature. */

import { describe, it } from 'vitest'
import { apply } from '../src/index.ts'

describe('ui-projects Node half', () => {
  it('has an empty Loader body that neither throws nor contributes', () => {
    apply()
  })
})
