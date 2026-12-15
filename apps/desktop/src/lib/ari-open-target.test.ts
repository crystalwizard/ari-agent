import { describe, expect, it } from 'vitest'

import {
  normalizeAriOpenString,
  pathFromAriDeepLink,
  pathFromOpenDeepLink,
  resolveAriOpenPath
} from './ari-open-target'

describe('normalizeAriOpenString', () => {
  it('accepts hash-router paths and strips a leading hash', () => {
    expect(normalizeAriOpenString('/index-network/intent/1')).toBe('/index-network/intent/1')
    expect(normalizeAriOpenString('#/index-network/intent/1')).toBe('/index-network/intent/1')
  })

  it('maps plugin-scoped ari:// deep links to the same path', () => {
    expect(normalizeAriOpenString('ari://index-network/intent/1')).toBe('/index-network/intent/1')
    expect(normalizeAriOpenString('ari://index-network/intent/1?focus=true')).toBe(
      '/index-network/intent/1?focus=true'
    )
  })

  it('maps ari://open/… deep links by stripping the open host', () => {
    expect(normalizeAriOpenString('ari://open/index-network/intent/1')).toBe('/index-network/intent/1')
    expect(normalizeAriOpenString('ari://open/settings/plugins')).toBe('/settings/plugins')
  })

  it('rejects reserved ari kinds and unsafe paths', () => {
    expect(normalizeAriOpenString('ari://blueprint/morning-brief')).toBeNull()
    expect(normalizeAriOpenString('ari://plugin/install')).toBeNull()
    expect(normalizeAriOpenString('https://example.com/x')).toBeNull()
    expect(normalizeAriOpenString('/../etc/passwd')).toBeNull()
    expect(normalizeAriOpenString('index-network')).toBeNull()
  })
})

describe('resolveAriOpenPath', () => {
  it('merges structured path + params', () => {
    expect(resolveAriOpenPath({ path: '/index-network/intent/1', params: { focus: 'true' } })).toBe(
      '/index-network/intent/1?focus=true'
    )
  })

  it('resolves href the same as a bare string', () => {
    expect(resolveAriOpenPath({ href: 'ari://index-network/intent/1' })).toBe('/index-network/intent/1')
  })
})

describe('pathFromAriDeepLink', () => {
  it('builds the navigate path from a plugin-scoped deep-link payload', () => {
    expect(pathFromAriDeepLink('index-network', 'intent/1')).toBe('/index-network/intent/1')
  })

  it('builds the navigate path from ari://open/… payloads', () => {
    expect(pathFromOpenDeepLink('index-network/intent/1')).toBe('/index-network/intent/1')
    expect(pathFromAriDeepLink('open', 'agent/42')).toBe('/agent/42')
  })

  it('ignores reserved kinds', () => {
    expect(pathFromAriDeepLink('blueprint', 'morning-brief')).toBeNull()
    expect(pathFromAriDeepLink('plugin', 'install')).toBeNull()
  })
})
