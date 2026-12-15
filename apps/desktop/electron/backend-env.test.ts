import assert from 'node:assert/strict'
import path from 'node:path'

import { test } from 'vitest'

import {
  appendUniquePathEntries,
  buildDesktopBackendEnv,
  buildDesktopBackendPath,
  ariManagedNodePathEntries,
  normalizeAriHomeRoot,
  pathEnvKey,
  POSIX_SANE_PATH_ENTRIES
} from './backend-env'

test('desktop backend PATH adds Ari-managed bins and missing POSIX sane entries', () => {
  const result = buildDesktopBackendPath({
    ariHome: '/Users/test/.ari',
    venvRoot: '/Users/test/.ari/ari-agent/venv',
    currentPath: '/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin',
    platform: 'darwin',
    pathModule: path.posix
  })

  const entries = result.split(':')
  // Both managed-Node layouts lead, POSIX-native shape first, then the venv.
  assert.deepEqual(entries.slice(0, 3), [
    '/Users/test/.ari/node/bin',
    '/Users/test/.ari/node',
    '/Users/test/.ari/ari-agent/venv/bin'
  ])
  assert.ok(entries.includes('/opt/homebrew/bin'), 'Apple Silicon Homebrew bin is added')
  assert.ok(entries.includes('/opt/homebrew/sbin'), 'Apple Silicon Homebrew sbin is added')
  assert.ok(entries.includes('/usr/local/sbin'), 'missing standard sbin is added')

  for (const expected of POSIX_SANE_PATH_ENTRIES) {
    assert.ok(entries.includes(expected), `${expected} should be present`)
  }
})

test('managed Node dirs lead with the platform-native layout but always offer both', () => {
  const posix = ariManagedNodePathEntries('/Users/test/.ari', {
    platform: 'darwin',
    pathModule: path.posix
  })

  const windows = ariManagedNodePathEntries('C:\\Users\\test\\AppData\\Local\\ari', {
    platform: 'win32',
    pathModule: path.win32
  })

  // install.sh uses node/bin; install.ps1 unpacks node.exe into node\ itself.
  // Both shapes are always emitted so migrated installs keep resolving.
  assert.deepEqual(posix, ['/Users/test/.ari/node/bin', '/Users/test/.ari/node'])
  assert.deepEqual(windows, [
    'C:\\Users\\test\\AppData\\Local\\ari\\node',
    'C:\\Users\\test\\AppData\\Local\\ari\\node\\bin'
  ])
})

test('managed Node dirs are empty without a Ari home', () => {
  assert.deepEqual(ariManagedNodePathEntries(undefined, { platform: 'darwin', pathModule: path.posix }), [])
  assert.deepEqual(ariManagedNodePathEntries('', { platform: 'win32', pathModule: path.win32 }), [])
})

test('every managed Node dir outranks the inherited PATH on both platforms', () => {
  for (const [platform, pathModule, home, inherited, delimiter] of [
    ['darwin', path.posix, '/Users/test/.ari', '/usr/local/bin:/usr/bin', ':'],
    ['win32', path.win32, 'C:\\ari', 'C:\\Program Files\\nodejs;C:\\Windows\\System32', ';']
  ] as const) {
    const entries = buildDesktopBackendPath({
      ariHome: home,
      venvRoot: null,
      currentPath: inherited,
      platform,
      pathModule
    }).split(delimiter)

    const managed = ariManagedNodePathEntries(home, { platform, pathModule })
    const firstInherited = Math.min(...inherited.split(delimiter).map(entry => entries.indexOf(entry)))

    for (const dir of managed) {
      assert.ok(
        entries.indexOf(dir) >= 0 && entries.indexOf(dir) < firstInherited,
        `${dir} must precede the inherited PATH on ${platform}`
      )
    }
  }
})

test('desktop backend PATH preserves first occurrence and avoids duplicates', () => {
  const result = buildDesktopBackendPath({
    ariHome: '/Users/test/.ari',
    venvRoot: '/Users/test/.ari/ari-agent/venv',
    currentPath: '/opt/homebrew/bin:/usr/bin:/opt/homebrew/bin:/bin',
    platform: 'darwin',
    pathModule: path.posix
  })

  const entries = result.split(':')
  assert.equal(entries.filter(entry => entry === '/opt/homebrew/bin').length, 1)
  assert.ok(
    entries.indexOf('/opt/homebrew/bin') < entries.indexOf('/opt/homebrew/sbin'),
    'existing Homebrew bin keeps its precedence over appended missing sane entries'
  )
})

test('buildDesktopBackendEnv extends PYTHONPATH and backend PATH together', () => {
  const env = buildDesktopBackendEnv({
    ariHome: '/Users/test/.ari',
    pythonPathEntries: ['/repo/ari-agent'],
    venvRoot: '/Users/test/.ari/ari-agent/venv',
    currentEnv: {
      PATH: '/usr/bin:/bin',
      PYTHONPATH: '/existing/pythonpath'
    },
    platform: 'darwin',
    pathModule: path.posix
  })

  assert.equal(env.PYTHONPATH, '/repo/ari-agent:/existing/pythonpath')
  assert.ok(
    env.PATH.startsWith(
      '/Users/test/.ari/node/bin:/Users/test/.ari/node:/Users/test/.ari/ari-agent/venv/bin:'
    )
  )
  assert.ok(env.PATH.includes('/opt/homebrew/bin'))
})

test('buildDesktopBackendEnv forces PYTHONUTF8 unless the user set it explicitly', () => {
  const defaulted = buildDesktopBackendEnv({
    ariHome: '/Users/test/.ari',
    currentEnv: { PATH: '/usr/bin' },
    platform: 'darwin',
    pathModule: path.posix
  })

  assert.equal(defaulted.PYTHONUTF8, '1')

  const optedOut = buildDesktopBackendEnv({
    ariHome: '/Users/test/.ari',
    currentEnv: { PATH: '/usr/bin', PYTHONUTF8: '0' },
    platform: 'darwin',
    pathModule: path.posix
  })

  assert.equal(optedOut.PYTHONUTF8, '0')
})

test('normalizeAriHomeRoot expands a literal leading ~ against the home directory, not cwd', () => {
  assert.equal(
    normalizeAriHomeRoot('~/.ari', { pathModule: path.posix, homedir: '/Users/test' }),
    '/Users/test/.ari'
  )
  assert.equal(
    normalizeAriHomeRoot('~/.ari/profiles/oracle', { pathModule: path.posix, homedir: '/Users/test' }),
    '/Users/test/.ari'
  )
  assert.equal(
    normalizeAriHomeRoot('~\\.ari', { pathModule: path.win32, homedir: 'C:\\Users\\test' }),
    'C:\\Users\\test\\.ari'
  )
  assert.equal(normalizeAriHomeRoot('~', { pathModule: path.posix, homedir: '/Users/test' }), '/Users/test')
})

test('normalizeAriHomeRoot maps profile homes back to the global Ari root', () => {
  assert.equal(
    normalizeAriHomeRoot('/Users/test/.ari/profiles/oracle', { pathModule: path.posix }),
    '/Users/test/.ari'
  )
  assert.equal(
    normalizeAriHomeRoot('C:\\Users\\test\\AppData\\Local\\ari\\profiles\\oracle', { pathModule: path.win32 }),
    'C:\\Users\\test\\AppData\\Local\\ari'
  )
  assert.equal(normalizeAriHomeRoot('/Users/test/.ari', { pathModule: path.posix }), '/Users/test/.ari')
})

test('Windows PATH casing and delimiter are preserved without POSIX sane entries', () => {
  const env = buildDesktopBackendEnv({
    ariHome: 'C:\\Users\\test\\AppData\\Local\\ari',
    pythonPathEntries: ['C:\\repo\\ari-agent'],
    venvRoot: 'C:\\Users\\test\\AppData\\Local\\ari\\ari-agent\\venv',
    currentEnv: {
      Path: 'C:\\Windows\\System32;C:\\Windows',
      PYTHONPATH: 'C:\\existing\\pythonpath'
    },
    platform: 'win32',
    pathModule: path.win32
  })

  assert.equal(pathEnvKey({ Path: 'x' }, 'win32'), 'Path')
  assert.equal(env.PATH, undefined)
  // Windows leads with the portable layout (install.ps1 unpacks node.exe
  // straight into node\, no bin\), then the POSIX shape for migrated installs.
  assert.ok(
    env.Path.startsWith(
      'C:\\Users\\test\\AppData\\Local\\ari\\node;C:\\Users\\test\\AppData\\Local\\ari\\node\\bin;'
    )
  )
  assert.ok(env.Path.includes('\\venv\\Scripts;'))
  assert.ok(env.Path.includes(';C:\\Windows\\System32;C:\\Windows'))
  assert.equal(env.Path.includes('/opt/homebrew/bin'), false)
})

test('appendUniquePathEntries drops empty entries and keeps first occurrence', () => {
  assert.equal(appendUniquePathEntries([':/a::/b', ['/a', '/c']], { delimiter: ':' }), '/a:/b:/c')
})
