import { describe, expect, it } from 'vitest'

import { resolveDeepLinkAction } from './deeplink-routes'

describe('resolveDeepLinkAction', () => {
  it('ignores every outside-plugin install link', () => {
    for (const kind of ['plugin', 'plugin-agent', 'plugin-desktop']) {
      expect(resolveDeepLinkAction({ kind, name: 'install', params: { repo: 'owner/repo' } })).toEqual({ type: 'ignore' })
    }

    expect(resolveDeepLinkAction({ kind: 'plugin', name: 'install', params: { catalog: 'x' } })).toEqual({
      type: 'ignore'
    })
  })

  it('routes blueprint composer inserts', () => {
    expect(
      resolveDeepLinkAction({
        kind: 'blueprint',
        name: 'morning-brief',
        params: { time: '08:00' }
      })
    ).toEqual({
      type: 'composer-blueprint',
      name: 'morning-brief',
      params: { time: '08:00' }
    })
  })
})
