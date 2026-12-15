import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { storedBoolean } from '@/lib/storage'

import { $keepAwake, setKeepAwake } from './keep-awake'

const KEY = 'ari.desktop.keepAwake.v1'
const desktopWindow = window as unknown as { ariDesktop?: Window['ariDesktop'] }
const initialAriDesktop = desktopWindow.ariDesktop
const setKeepAwakeBridge = vi.fn()

beforeEach(() => {
  desktopWindow.ariDesktop = { setKeepAwake: setKeepAwakeBridge } as unknown as Window['ariDesktop']
  setKeepAwake(false)
  setKeepAwakeBridge.mockClear()
})

afterEach(() => {
  desktopWindow.ariDesktop = initialAriDesktop
})

describe('keep-awake store', () => {
  it('persists the pref and mirrors it to the main process', () => {
    setKeepAwake(true)
    expect($keepAwake.get()).toBe(true)
    expect(storedBoolean(KEY, false)).toBe(true)
    expect(setKeepAwakeBridge).toHaveBeenLastCalledWith(true)

    setKeepAwake(false)
    expect(storedBoolean(KEY, true)).toBe(false)
    expect(setKeepAwakeBridge).toHaveBeenLastCalledWith(false)
  })
})
