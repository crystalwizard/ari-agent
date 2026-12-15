import assert from 'node:assert/strict'

import { test } from 'vitest'

import { desktopBackendSpawnEnv, guestOnboardingEnabled, skipIntroEnabled } from './guest-onboarding'
import { buildSpawnCommand } from './remote-lifecycle'

test('skipIntroEnabled: exactly "1" in env or --skip-intro on argv skips the first-run film', () => {
  assert.equal(skipIntroEnabled([], { ARI_SKIP_INTRO: '1' }), true)
  assert.equal(skipIntroEnabled(['electron', '.', '--skip-intro'], {}), true)

  assert.equal(skipIntroEnabled([], {}), false)
  assert.equal(skipIntroEnabled([], { ARI_SKIP_INTRO: 'true' }), false)
})

test('guestOnboardingEnabled: exactly "1" in env or --guest-onboarding on argv turns the free tier on', () => {
  assert.equal(guestOnboardingEnabled([], { ARI_GUEST_ONBOARDING: '1' }), true)
  assert.equal(guestOnboardingEnabled(['electron', '.', '--guest-onboarding'], {}), true)

  assert.equal(guestOnboardingEnabled([], {}), false)
  assert.equal(guestOnboardingEnabled([], { ARI_GUEST_ONBOARDING: 'true' }), false)
  assert.equal(guestOnboardingEnabled([], { ARI_GUEST_ONBOARDING: '0' }), false)
  assert.equal(guestOnboardingEnabled(['electron', '.', '--local'], { ARI_GUEST_ONBOARDING: '' }), false)
})

test('desktopBackendSpawnEnv stamps the launch decision last and never lets an inherited value leak', () => {
  const base = {
    ARI_HOME: '/tmp/home',
    ARI_DESKTOP: '1',
    ARI_GUEST_ONBOARDING: '1',
    PATH: '/usr/bin'
  }

  const on = desktopBackendSpawnEnv({ ...base, ARI_GUEST_ONBOARDING: '0' }, true)
  assert.equal(on.ARI_GUEST_ONBOARDING, '1')

  const off = desktopBackendSpawnEnv(base, false)
  assert.equal(off.ARI_GUEST_ONBOARDING, '0', 'a stray inherited "1" must not turn the free tier on')

  for (const env of [on, off]) {
    assert.equal(env.ARI_HOME, base.ARI_HOME)
    assert.equal(env.ARI_DESKTOP, base.ARI_DESKTOP)
    assert.equal(env.PATH, base.PATH)
  }
})

test('remote SSH spawn command carries ARI_GUEST_ONBOARDING=1 only when the launch decided on', () => {
  const on = buildSpawnCommand('/x/ari', 'work', { logPath: '~/.ari/log', guestOnboarding: true })
  assert.match(on, /exec env ARI_DESKTOP=1 ARI_GUEST_ONBOARDING=1 /)

  const off = buildSpawnCommand('/x/ari', 'work', { logPath: '~/.ari/log', guestOnboarding: false })
  assert.match(off, /exec env ARI_DESKTOP=1 /)
  assert.doesNotMatch(off, /ARI_GUEST_ONBOARDING/)

  const unset = buildSpawnCommand('/x/ari', 'work', { logPath: '~/.ari/log' })
  assert.doesNotMatch(unset, /ARI_GUEST_ONBOARDING/)
})
