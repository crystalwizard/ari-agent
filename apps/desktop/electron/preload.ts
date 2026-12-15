import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron'

import type { DesktopProfileRoute } from './desktop-profile'
import type { HudModifierApi, HudModifierStatus } from './hud-modifier-types'
import { customWindowControlsEnabled } from './window-controls'

// Which translucency the OS can back. Asked synchronously because the renderer
// needs it before its first paint, and answered by main because deciding it
// needs `os.release()` — a sandboxed preload may only require electron, events,
// timers and url, so importing node:os here throws before contextBridge runs
// and takes the ENTIRE bridge down with it (window.ariDesktop undefined =>
// "Desktop IPC bridge is unavailable"). No reply means no glass, which degrades
// to an ordinary opaque window rather than a page thinned over nothing.
const translucencySupport = ipcRenderer.sendSync('ari:translucency:support')
const hudWindowing = ipcRenderer.sendSync('ari:hud:windowing')
const hudNativeDrag = hudWindowing?.nativeDrag === true
const launchFlags = ipcRenderer.sendSync('ari:launch-flags')

contextBridge.exposeInMainWorld('ariDesktop', {
  glassSupported: translucencySupport?.glass === true,
  translucencySupported: translucencySupport?.translucency === true,
  // Launch-flag fact: the app was started with --local, so the renderer may
  // show the local-models surfaces. Static for the window's lifetime.
  localModelsEnabled: launchFlags?.localModels === true,
  // Launch-flag fact: the Nous free tier is on for this launch
  // (ARI_GUEST_ONBOARDING=1 or --guest-onboarding). Read-only; the same
  // decision is stamped onto every backend the app spawns.
  guestOnboardingEnabled: launchFlags?.guestOnboarding === true,
  // Launch-flag fact: skip the first-run film (ARI_SKIP_INTRO=1 or
  // --skip-intro). Rehearsal aid for the guided chat behind it.
  skipIntro: launchFlags?.skipIntro === true,
  getConnection: (profile, opts) => ipcRenderer.invoke('ari:connection', profile, opts),
  // Registry-scoped backend resolution: { connectionId, profile } → descriptor.
  getConnectionFor: payload => ipcRenderer.invoke('ari:connection:for', payload),
  getProfileRoutes: profiles => ipcRenderer.invoke('ari:plugin-profile-routes', profiles),
  revalidateConnection: () => ipcRenderer.invoke('ari:connection:revalidate'),
  touchBackend: (profile, options) => ipcRenderer.invoke('ari:backend:touch', profile, options),
  getPoolLimits: () => ipcRenderer.invoke('ari:pool-limits:get'),
  setPoolLimits: limits => ipcRenderer.invoke('ari:pool-limits:set', limits),
  getGatewayWsUrl: profile => ipcRenderer.invoke('ari:gateway:ws-url', profile),
  // Registry-scoped fresh WS URL: { connectionId, profile } → result shape of
  // getGatewayWsUrl, minted against that connection's backend.
  getGatewayWsUrlFor: payload => ipcRenderer.invoke('ari:gateway:ws-url-for', payload),
  // Union agent roster across every registered connection.
  getAgentRoster: () => ipcRenderer.invoke('ari:agents:roster'),
  openSessionWindow: (sessionId, opts) => ipcRenderer.invoke('ari:window:openSession', sessionId, opts),
  openSessionInTerminal: (sessionId, opts) => ipcRenderer.invoke('ari:window:openInTerminal', sessionId, opts),
  openWindow: (options?: DesktopProfileRoute) => ipcRenderer.invoke('ari:window:openInstance', options),
  openBrowserWindow: tabId => ipcRenderer.invoke('ari:window:openBrowser', tabId),
  onBrowserPopoutClosed: callback => {
    const listener = (_event, tabId) => callback(tabId)
    ipcRenderer.on('ari:browser-popout:closed', listener)

    return () => ipcRenderer.removeListener('ari:browser-popout:closed', listener)
  },
  claimAmbientCue: key => ipcRenderer.invoke('ari:ambient:claim', key),
  windowControls: {
    custom: customWindowControlsEnabled(),
    minimize: () => ipcRenderer.send('ari:window-control', 'minimize'),
    toggleMaximize: () => ipcRenderer.send('ari:window-control', 'toggle-maximize'),
    close: () => ipcRenderer.send('ari:window-control', 'close')
  },
  wakeIndicator: {
    getState: () => ipcRenderer.invoke('ari:wake-indicator:get'),
    setState: state => ipcRenderer.send('ari:wake-indicator:set', state),
    onState: callback => {
      const listener = (_event, state) => callback(state)
      ipcRenderer.on('ari:wake-indicator:state', listener)

      return () => ipcRenderer.removeListener('ari:wake-indicator:state', listener)
    }
  },
  chatOnboarding: {
    grow: request => ipcRenderer.send('ari:chat-onboarding:grow', request),
    soloBoot: () => ipcRenderer.send('ari:chat-onboarding:solo-boot')
  },
  introReveal: {
    open: (payload?: { hideMain?: boolean }) => ipcRenderer.invoke('ari:intro-reveal:open', payload),
    close: (payload?: { showMain?: boolean }) => ipcRenderer.invoke('ari:intro-reveal:close', payload),
    skip: () => ipcRenderer.send('ari:intro-reveal:skip'),
    ready: () => ipcRenderer.send('ari:intro-reveal:ready'),
    onSkip: callback => {
      const listener = () => callback()

      ipcRenderer.on('ari:intro-reveal:skip', listener)

      return () => ipcRenderer.removeListener('ari:intro-reveal:skip', listener)
    },
    onClosed: callback => {
      const listener = () => callback()

      ipcRenderer.on('ari:intro-reveal:closed', listener)

      return () => ipcRenderer.removeListener('ari:intro-reveal:closed', listener)
    }
  },
  petOverlay: {
    // Main renderer → main process: window lifecycle + drag. `request` is
    // `{ bounds, screen }`; resolves with the screen bounds it actually used.
    open: request => ipcRenderer.invoke('ari:pet-overlay:open', request),
    close: () => ipcRenderer.invoke('ari:pet-overlay:close'),
    setBounds: bounds => ipcRenderer.send('ari:pet-overlay:set-bounds', bounds),
    setIgnoreMouse: ignore => ipcRenderer.send('ari:pet-overlay:ignore-mouse', ignore),
    // Flip the overlay focusable (and focus it) while the composer needs keys.
    setFocusable: focusable => ipcRenderer.send('ari:pet-overlay:set-focusable', focusable),
    // Main renderer → overlay (forwarded by main): push the latest pet state.
    pushState: payload => ipcRenderer.send('ari:pet-overlay:state', payload),
    // Overlay → main renderer (forwarded by main): pop back in / composer submit.
    control: payload => ipcRenderer.send('ari:pet-overlay:control', payload),
    // Overlay subscribes to state pushes.
    onState: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('ari:pet-overlay:state', listener)

      return () => ipcRenderer.removeListener('ari:pet-overlay:state', listener)
    },
    // Main renderer subscribes to overlay control messages.
    onControl: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('ari:pet-overlay:control', listener)

      return () => ipcRenderer.removeListener('ari:pet-overlay:control', listener)
    }
  },
  // HUD mode: the chrome-free floating chat. A full app renderer (own gateway)
  // sized as a floating bar, so it mounts the real composer. Main owns the
  // window; `onChanged` keeps every window's toggle truthful.
  hud: {
    nativeDrag: hudNativeDrag,
    windowing: {
      clientPlacement: hudWindowing?.clientPlacement !== false,
      controlDrag: hudWindowing?.controlDrag === true,
      nativeDrag: hudNativeDrag,
      solid: hudWindowing?.solid === true,
      workspaceTransfer: hudWindowing?.workspaceTransfer === true
    },
    open: request => ipcRenderer.invoke('ari:hud:open', request),
    close: () => ipcRenderer.invoke('ari:hud:close'),
    setIgnoreMouse: ignore => ipcRenderer.send('ari:hud:ignore-mouse', ignore),
    beginMove: () => ipcRenderer.send('ari:hud:begin-move'),
    endMove: () => ipcRenderer.send('ari:hud:end-move'),
    moveBy: delta => ipcRenderer.send('ari:hud:move-by', delta),
    setWorkspaceTransfer: transferring => ipcRenderer.send('ari:hud:workspace-transfer', transferring),
    setBounds: bounds => ipcRenderer.send('ari:hud:set-bounds', bounds),
    resetLayout: () => ipcRenderer.invoke('ari:hud:reset-layout'),
    // Whether the band covers the window below the bar. Main pairs it with the
    // user's translucency setting to decide the native frost (macOS vibrancy /
    // Windows 11 DWM backdrop) — see hudFrostFor.
    setFrost: showing => ipcRenderer.invoke('ari:hud:frost', showing),
    // The HUD tells main which session it is on; main hands that back to the
    // app window when the HUD closes, so the app can re-home onto it.
    setSession: sessionId => ipcRenderer.send('ari:hud:session', sessionId),
    onGoto: callback => {
      const listener = (_event, sessionId) => callback(sessionId)
      ipcRenderer.on('ari:hud:goto', listener)

      return () => ipcRenderer.removeListener('ari:hud:goto', listener)
    },
    onChanged: callback => {
      const listener = (_event, state) => callback(state)
      ipcRenderer.on('ari:hud:changed', listener)

      return () => ipcRenderer.removeListener('ari:hud:changed', listener)
    },
    // Linux only, and silent elsewhere: where the cursor is, in page
    // coordinates, or null when it has left the window. Stands in for the
    // mousemove that `setIgnoreMouseEvents(true, { forward: true })` delivers on
    // macOS and Windows but not here.
    onCursor: callback => {
      const listener = (_event, point) => callback(point)
      ipcRenderer.on('ari:hud:cursor', listener)

      return () => ipcRenderer.removeListener('ari:hud:cursor', listener)
    },
    // Main's game-overlay watch: whether a fullscreen app (a game) is under
    // the HUD, so the renderer can step back to the low-opacity overlay
    // treatment while one owns the screen.
    onGameOverlay: callback => {
      const listener = (_event, state) => callback(state)
      ipcRenderer.on('ari:hud:game-overlay', listener)

      return () => ipcRenderer.removeListener('ari:hud:game-overlay', listener)
    }
  },
  hudModifier: {
    getSettings: () => ipcRenderer.invoke('ari:hud-modifier:settings:get'),
    setEnabled: enabled => ipcRenderer.invoke('ari:hud-modifier:settings:set', enabled),
    openPermissionSettings: () => ipcRenderer.invoke('ari:hud-modifier:permission'),
    onStatus: callback => {
      const listener = (_event: Electron.IpcRendererEvent, status: HudModifierStatus) => callback(status)
      ipcRenderer.on('ari:hud-modifier:status', listener)

      return () => ipcRenderer.removeListener('ari:hud-modifier:status', listener)
    }
  } satisfies HudModifierApi,
  // macOS native screenshot gesture; captures require a main-issued request.
  screenshot:
    process.platform === 'darwin'
      ? {
          getSettings: () => ipcRenderer.invoke('ari:screenshot:settings:get'),
          setEnabled: enabled => ipcRenderer.invoke('ari:screenshot:settings:set', enabled),
          openPermissionSettings: kind => ipcRenderer.invoke('ari:screenshot:permission', kind),
          capture: requestId => ipcRenderer.invoke('ari:screenshot:capture', requestId),
          onStatus: callback => {
            const listener = (_event, status) => callback(status)
            ipcRenderer.on('ari:screenshot:status', listener)

            return () => ipcRenderer.removeListener('ari:screenshot:status', listener)
          },
          onRequest: callback => {
            const channel = 'ari:screenshot:request'
            const listener = (_event, requestId) => callback(requestId)

            if (ipcRenderer.listenerCount(channel) === 0) {
              ipcRenderer.send('ari:screenshot:subscribe', true)
            }

            ipcRenderer.on(channel, listener)

            return () => {
              ipcRenderer.removeListener(channel, listener)

              if (ipcRenderer.listenerCount(channel) === 0) {
                ipcRenderer.send('ari:screenshot:subscribe', false)
              }
            }
          }
        }
      : undefined,
  // Quick Entry: the global-hotkey mini composer window. Main owns the OS
  // shortcut + the persisted preference; the quick window only captures text
  // and hands it back, and the primary renderer submits it through the normal
  // prompt path.
  quickEntry: {
    getSettings: () => ipcRenderer.invoke('ari:quick-entry:settings:get'),
    setSettings: patch => ipcRenderer.invoke('ari:quick-entry:settings:set', patch),
    submit: payload => ipcRenderer.send('ari:quick-entry:submit', payload),
    dismiss: () => ipcRenderer.send('ari:quick-entry:dismiss'),
    // Primary renderer → main → quick window: gateway connection state + the
    // recent-session options the target picker offers. Main caches the latest
    // payload so a freshly spawned quick window starts from truth.
    pushState: payload => ipcRenderer.send('ari:quick-entry:state', payload),
    // Quick window subscribes to those pushes.
    onState: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('ari:quick-entry:state', listener)

      return () => ipcRenderer.removeListener('ari:quick-entry:state', listener)
    },
    // Main → primary renderer: a submit captured by the quick window.
    onSubmit: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('ari:quick-entry:submit', listener)

      return () => ipcRenderer.removeListener('ari:quick-entry:submit', listener)
    },
    // Main → quick window: you were just summoned (reset draft + refocus).
    onShown: callback => {
      const listener = () => callback()
      ipcRenderer.on('ari:quick-entry:shown', listener)

      return () => ipcRenderer.removeListener('ari:quick-entry:shown', listener)
    }
  },
  getBootProgress: () => ipcRenderer.invoke('ari:boot-progress:get'),
  getConnectionConfig: profile => ipcRenderer.invoke('ari:connection-config:get', profile),
  saveConnectionConfig: payload => ipcRenderer.invoke('ari:connection-config:save', payload),
  applyConnectionConfig: payload => ipcRenderer.invoke('ari:connection-config:apply', payload),
  testConnectionConfig: payload => ipcRenderer.invoke('ari:connection-config:test', payload),
  // Opt-in OS-keychain encryption for stored gateway secrets (default off —
  // see secret-storage-policy.ts). get never touches the OS keychain.
  getSecretStorageEncryption: () => ipcRenderer.invoke('ari:secret-storage:get'),
  setSecretStorageEncryption: (on: boolean) => ipcRenderer.invoke('ari:secret-storage:set', on),
  // v2 multi-connection registry: named agent sources (local / remote / cloud / ssh).
  connections: {
    list: () => ipcRenderer.invoke('ari:connections:list'),
    save: payload => ipcRenderer.invoke('ari:connections:save', payload),
    remove: id => ipcRenderer.invoke('ari:connections:remove', id),
    setPrimary: id => ipcRenderer.invoke('ari:connections:set-primary', id),
    setLaunchMode: mode => ipcRenderer.invoke('ari:connections:set-launch-mode', mode),
    setLastUsed: id => ipcRenderer.invoke('ari:connections:set-last-used', id),
    test: id => ipcRenderer.invoke('ari:connections:test', id),
    updateManaged: id => ipcRenderer.invoke('ari:connections:update-managed', id),
    // Fan out `ari update` to every eligible registered connection.
    // Optional excludeIds skips rows the caller updates through another path.
    updateAll: options => ipcRenderer.invoke('ari:connections:update-all', options),
    // Registry lifecycle push (main → renderer): a connection was removed or
    // materially edited, so secondaries scoped to it must be disposed (and,
    // for edits, re-dialed at the new target).
    onChanged: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('ari:connections:changed', listener)

      return () => ipcRenderer.removeListener('ari:connections:changed', listener)
    }
  },
  sshConfigHosts: () => ipcRenderer.invoke('ari:ssh-config:hosts'),
  sshResolveHost: host => ipcRenderer.invoke('ari:ssh-config:resolve', host),
  probeConnectionConfig: remoteUrl => ipcRenderer.invoke('ari:connection-config:probe', remoteUrl),
  oauthLoginConnectionConfig: remoteUrl => ipcRenderer.invoke('ari:connection-config:oauth-login', remoteUrl),
  oauthLogoutConnectionConfig: remoteUrl => ipcRenderer.invoke('ari:connection-config:oauth-logout', remoteUrl),
  // Ari Cloud: one portal login powers discovery + silent per-agent sign-in
  // (cloud-auto-discovery Phase 3).
  cloud: {
    status: () => ipcRenderer.invoke('ari:cloud:status'),
    login: () => ipcRenderer.invoke('ari:cloud:login'),
    logout: () => ipcRenderer.invoke('ari:cloud:logout'),
    discover: org => ipcRenderer.invoke('ari:cloud:discover', org),
    agentSignIn: dashboardUrl => ipcRenderer.invoke('ari:cloud:agent-sign-in', dashboardUrl)
  },
  profile: {
    getDefault: () => ipcRenderer.invoke('ari:profile:default:get'),
    setDefault: (route: DesktopProfileRoute) => ipcRenderer.invoke('ari:profile:default:set', route),
    onDefaultChanged: (callback: (route: DesktopProfileRoute | null) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, route: DesktopProfileRoute | null) => callback(route)
      ipcRenderer.on('ari:profile:default:changed', listener)

      return () => ipcRenderer.removeListener('ari:profile:default:changed', listener)
    },
    get: () => ipcRenderer.invoke('ari:profile:get'),
    remember: name => ipcRenderer.invoke('ari:profile:remember', name),
    set: name => ipcRenderer.invoke('ari:profile:set', name)
  },
  api: request => ipcRenderer.invoke('ari:api', request),
  notify: payload => ipcRenderer.invoke('ari:notify', payload),
  requestMicrophoneAccess: () => ipcRenderer.invoke('ari:requestMicrophoneAccess'),
  readWindowBelow: () => ipcRenderer.invoke('ari:window:readBelow'),
  readFileDataUrl: filePath => ipcRenderer.invoke('ari:readFileDataUrl', filePath),
  readFileDataUrlForAttach: filePath => ipcRenderer.invoke('ari:readFileDataUrlForAttach', filePath),
  dataUrlReadMax: {
    get: () => ipcRenderer.invoke('ari:data-url-read-max:get'),
    set: maxMb => ipcRenderer.invoke('ari:data-url-read-max:set', maxMb)
  },
  readFileText: filePath => ipcRenderer.invoke('ari:readFileText', filePath),
  readPluginSource: (filePath: string) => ipcRenderer.invoke('ari:readPluginSource', filePath),
  selectPaths: options => ipcRenderer.invoke('ari:selectPaths', options),
  selectSavePath: options => ipcRenderer.invoke('ari:selectSavePath', options),
  writeClipboard: text => ipcRenderer.invoke('ari:writeClipboard', text),
  readClipboard: () => ipcRenderer.invoke('ari:readClipboard'),
  saveGatewayFile: payload => ipcRenderer.invoke('ari:saveGatewayFile', payload),
  saveImageFromUrl: url => ipcRenderer.invoke('ari:saveImageFromUrl', url),
  contextMenuEdit: command => ipcRenderer.invoke('ari:context-menu:edit', command),
  contextMenuCopyImage: () => ipcRenderer.invoke('ari:context-menu:copy-image'),
  contextMenuSpellcheck: action => ipcRenderer.invoke('ari:context-menu:spellcheck', action),
  contextMenuGuestAddWord: payload => ipcRenderer.invoke('ari:context-menu:guest-add-word', payload),
  onContextMenuSpellcheck: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('ari:context-menu-spellcheck', listener)

    return () => ipcRenderer.removeListener('ari:context-menu-spellcheck', listener)
  },
  saveImageBuffer: (data, ext, name) => ipcRenderer.invoke('ari:saveImageBuffer', { data, ext, name }),
  capturePreview: payload => ipcRenderer.invoke('ari:capturePreview', payload),
  savePastedText: text => ipcRenderer.invoke('ari:savePastedText', { text }),
  saveClipboardImage: () => ipcRenderer.invoke('ari:saveClipboardImage'),
  getPathForFile: file => {
    try {
      return webUtils.getPathForFile(file) || ''
    } catch {
      return ''
    }
  },
  normalizePreviewTarget: (target, baseDir) => ipcRenderer.invoke('ari:normalizePreviewTarget', target, baseDir),
  watchPreviewFile: url => ipcRenderer.invoke('ari:watchPreviewFile', url),
  watchDirectory: dir => ipcRenderer.invoke('ari:watchDirectory', dir),
  stopPreviewFileWatch: id => ipcRenderer.invoke('ari:stopPreviewFileWatch', id),
  setActiveWork: payload => ipcRenderer.send('ari:active-work', payload),
  setTitleBarTheme: payload => ipcRenderer.send('ari:titlebar-theme', payload),
  setNativeTheme: mode => ipcRenderer.send('ari:native-theme', mode),
  setTranslucency: payload => ipcRenderer.send('ari:translucency', payload),
  setKeepAwake: on => ipcRenderer.send('ari:keep-awake', on),
  minimizeToTray: {
    get: () => ipcRenderer.invoke('ari:minimize-to-tray:get'),
    set: on => ipcRenderer.invoke('ari:minimize-to-tray:set', on),
    onChanged: callback => {
      const listener = (_event, status) => callback(status)
      ipcRenderer.on('ari:minimize-to-tray:changed', listener)

      return () => ipcRenderer.removeListener('ari:minimize-to-tray:changed', listener)
    }
  },
  setDisableF12: blocked => ipcRenderer.send('ari:devtools:disable-f12', blocked),
  setPreviewShortcutActive: active => ipcRenderer.send('ari:previewShortcutActive', Boolean(active)),
  openExternal: url => ipcRenderer.invoke('ari:openExternal', url),
  mcpOauth: {
    // One-shot loopback listener for MCP OAuth against remote backends: bind
    // on this machine, hand redirectUri to mcp.servers.oauth.start, then wait
    // for the provider redirect and relay code/state via oauth.callback.
    listen: () => ipcRenderer.invoke('ari:mcp-oauth:listen'),
    wait: (id, timeoutMs) => ipcRenderer.invoke('ari:mcp-oauth:wait', id, timeoutMs),
    cancel: id => ipcRenderer.invoke('ari:mcp-oauth:cancel', id)
  },
  openPreviewInBrowser: url => ipcRenderer.invoke('ari:openPreviewInBrowser', url),
  reachPreviewUrl: url => ipcRenderer.invoke('ari:preview:reach', url),
  setActiveConnectionRoute: route => ipcRenderer.send('ari:connection:active-route', route),
  fetchLinkTitle: url => ipcRenderer.invoke('ari:fetchLinkTitle', url),
  resolveFavicon: url => ipcRenderer.invoke('ari:resolveFavicon', url),
  sanitizeWorkspaceCwd: cwd => ipcRenderer.invoke('ari:workspace:sanitize', cwd),
  settings: {
    getDefaultProjectDir: () => ipcRenderer.invoke('ari:setting:defaultProjectDir:get'),
    setDefaultProjectDir: dir => ipcRenderer.invoke('ari:setting:defaultProjectDir:set', dir),
    pickDefaultProjectDir: () => ipcRenderer.invoke('ari:setting:defaultProjectDir:pick')
  },
  zoom: {
    // Current zoom of this window, as { level, percent }.
    get: () => ipcRenderer.invoke('ari:zoom:get'),
    // Synchronous zoom factor (1 = 100%). Coordinate math needs it in the
    // same tick as the event it converts, so no IPC round-trip here.
    factor: () => webFrame.getZoomFactor(),
    setPercent: percent => ipcRenderer.send('ari:zoom:set-percent', percent),
    // Fires on every zoom change, including the Ctrl/Cmd +/-/0 shortcuts,
    // so the settings UI can stay in sync with the keyboard.
    onChanged: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('ari:zoom:changed', listener)

      return () => ipcRenderer.removeListener('ari:zoom:changed', listener)
    }
  },
  revealLogs: () => ipcRenderer.invoke('ari:logs:reveal'),
  getRecentLogs: () => ipcRenderer.invoke('ari:logs:recent'),
  // Fire-and-forget: persists a renderer error-boundary catch (with component
  // stack) to desktop.log so crashes survive the window (#79428).
  reportRendererError: report => ipcRenderer.send('ari:logs:renderer-error', report),
  readDir: dirPath => ipcRenderer.invoke('ari:fs:readDir', dirPath),
  gitRoot: startPath => ipcRenderer.invoke('ari:fs:gitRoot', startPath),
  revealPath: targetPath => ipcRenderer.invoke('ari:fs:reveal', targetPath),
  openDir: dirPath => ipcRenderer.invoke('ari:fs:openDir', dirPath),
  desktopPluginsRoot: () => ipcRenderer.invoke('ari:fs:desktopPluginsRoot'),
  reconcileDesktopPlugins: () => ipcRenderer.invoke('ari:fs:reconcileDesktopPlugins'),
  logsRoot: () => ipcRenderer.invoke('ari:fs:logsRoot'),
  renamePath: (targetPath, newName) => ipcRenderer.invoke('ari:fs:rename', targetPath, newName),
  writeTextFile: (filePath, content) => ipcRenderer.invoke('ari:fs:writeText', filePath, content),
  trashPath: targetPath => ipcRenderer.invoke('ari:fs:trash', targetPath),
  git: {
    worktreeList: repoPath => ipcRenderer.invoke('ari:git:worktreeList', repoPath),
    worktreeAdd: (repoPath, options) => ipcRenderer.invoke('ari:git:worktreeAdd', repoPath, options),
    worktreeRemove: (repoPath, worktreePath, options) =>
      ipcRenderer.invoke('ari:git:worktreeRemove', repoPath, worktreePath, options),
    branchSwitch: (repoPath, branch) => ipcRenderer.invoke('ari:git:branchSwitch', repoPath, branch),
    branchList: repoPath => ipcRenderer.invoke('ari:git:branchList', repoPath),
    baseBranchList: repoPath => ipcRenderer.invoke('ari:git:baseBranchList', repoPath),
    repoStatus: repoPath => ipcRenderer.invoke('ari:git:repoStatus', repoPath),
    fileDiff: (repoPath, filePath) => ipcRenderer.invoke('ari:git:fileDiff', repoPath, filePath),
    scanRepos: (roots, options) => ipcRenderer.invoke('ari:git:scanRepos', roots, options),
    review: {
      list: (repoPath, scope, baseRef) => ipcRenderer.invoke('ari:git:review:list', repoPath, scope, baseRef),
      diff: (repoPath, filePath, scope, baseRef, staged) =>
        ipcRenderer.invoke('ari:git:review:diff', repoPath, filePath, scope, baseRef, staged),
      stage: (repoPath, filePath) => ipcRenderer.invoke('ari:git:review:stage', repoPath, filePath),
      unstage: (repoPath, filePath) => ipcRenderer.invoke('ari:git:review:unstage', repoPath, filePath),
      revert: (repoPath, filePath) => ipcRenderer.invoke('ari:git:review:revert', repoPath, filePath),
      revParse: (repoPath, ref) => ipcRenderer.invoke('ari:git:review:revParse', repoPath, ref),
      commit: (repoPath, message, push) => ipcRenderer.invoke('ari:git:review:commit', repoPath, message, push),
      commitContext: repoPath => ipcRenderer.invoke('ari:git:review:commitContext', repoPath),
      push: repoPath => ipcRenderer.invoke('ari:git:review:push', repoPath),
      shipInfo: repoPath => ipcRenderer.invoke('ari:git:review:shipInfo', repoPath),
      prList: (repoPath, branches, numbers) =>
        ipcRenderer.invoke('ari:git:review:prList', repoPath, branches, numbers),
      createPr: repoPath => ipcRenderer.invoke('ari:git:review:createPr', repoPath)
    }
  },
  terminal: {
    attach: id => ipcRenderer.invoke('ari:terminal:attach', id),
    cwd: id => ipcRenderer.invoke('ari:terminal:cwd', id),
    dispose: id => ipcRenderer.invoke('ari:terminal:dispose', id),
    resize: (id, size) => ipcRenderer.invoke('ari:terminal:resize', id, size),
    start: options => ipcRenderer.invoke('ari:terminal:start', options),
    write: (id, data) => ipcRenderer.invoke('ari:terminal:write', id, data),
    onData: (id, callback) => {
      const channel = `ari:terminal:${id}:data`
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on(channel, listener)

      return () => ipcRenderer.removeListener(channel, listener)
    },
    onExit: (id, callback) => {
      const channel = `ari:terminal:${id}:exit`
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on(channel, listener)

      return () => ipcRenderer.removeListener(channel, listener)
    }
  },
  onClosePreviewRequested: callback => {
    const listener = () => callback()
    ipcRenderer.on('ari:close-preview-requested', listener)

    return () => ipcRenderer.removeListener('ari:close-preview-requested', listener)
  },
  onPreviewNav: callback => {
    const listener = (_event, command) => callback(command)
    ipcRenderer.on('ari:preview-nav', listener)

    return () => ipcRenderer.removeListener('ari:preview-nav', listener)
  },
  onOpenFolderRequested: callback => {
    const listener = () => callback()
    ipcRenderer.on('ari:open-folder-requested', listener)

    return () => ipcRenderer.removeListener('ari:open-folder-requested', listener)
  },
  onOpenUpdatesRequested: callback => {
    const listener = () => callback()
    ipcRenderer.on('ari:open-updates', listener)

    return () => ipcRenderer.removeListener('ari:open-updates', listener)
  },
  onDeepLink: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('ari:deep-link', listener)

    return () => ipcRenderer.removeListener('ari:deep-link', listener)
  },
  signalDeepLinkReady: () => ipcRenderer.invoke('ari:deep-link-ready'),
  probePluginRepo: payload => ipcRenderer.invoke('ari:plugin:probe', payload),
  installDesktopPlugin: payload => ipcRenderer.invoke('ari:plugin:installDesktop', payload),
  removeDesktopPlugin: payload => ipcRenderer.invoke('ari:plugin:removeDesktop', payload),
  onWindowStateChanged: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('ari:window-state-changed', listener)

    return () => ipcRenderer.removeListener('ari:window-state-changed', listener)
  },
  onFocusSession: callback => {
    const listener = (_event, sessionId) => callback(sessionId)
    ipcRenderer.on('ari:focus-session', listener)

    return () => ipcRenderer.removeListener('ari:focus-session', listener)
  },
  onNotificationAction: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('ari:notification-action', listener)

    return () => ipcRenderer.removeListener('ari:notification-action', listener)
  },
  onNotificationActivate: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('ari:notification-activate', listener)

    return () => ipcRenderer.removeListener('ari:notification-activate', listener)
  },
  onPreviewFileChanged: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('ari:preview-file-changed', listener)

    return () => ipcRenderer.removeListener('ari:preview-file-changed', listener)
  },
  onBackendExit: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('ari:backend-exit', listener)

    return () => ipcRenderer.removeListener('ari:backend-exit', listener)
  },
  // Cooperative pool retirement (main → renderer): the pooled backend under
  // `poolKey` is being stopped for a foreground open. Park that scope; do not
  // redial into the slot it vacated.
  onPoolBackendRetiring: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('ari:pool:retiring', listener)

    return () => ipcRenderer.removeListener('ari:pool:retiring', listener)
  },
  // Soft gateway-mode apply finished tearing down the primary backend. Renderer
  // should wipe session lists + re-dial without a window reload.
  onConnectionApplied: callback => {
    const listener = () => callback()
    ipcRenderer.on('ari:connection:applied', listener)

    return () => ipcRenderer.removeListener('ari:connection:applied', listener)
  },
  onPowerResume: callback => {
    const listener = () => callback()
    ipcRenderer.on('ari:power-resume', listener)

    return () => ipcRenderer.removeListener('ari:power-resume', listener)
  },
  // AC ↔ battery transitions; renderers slow their backstop polls on battery.
  getOnBattery: () => ipcRenderer.invoke('ari:power-battery:get'),
  onBatteryChanged: callback => {
    const listener = (_event, onBattery) => callback(Boolean(onBattery))
    ipcRenderer.on('ari:power-battery', listener)

    return () => ipcRenderer.removeListener('ari:power-battery', listener)
  },
  onBootProgress: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('ari:boot-progress', listener)

    return () => ipcRenderer.removeListener('ari:boot-progress', listener)
  },
  // First-launch bootstrap progress -- emitted by the install.ps1 stage
  // runner in main.ts (apps/desktop/electron/bootstrap-runner.ts).
  // Renderer's install overlay subscribes to live events and queries the
  // current snapshot via getBootstrapState() to recover after a devtools
  // reload mid-bootstrap.
  getBootstrapState: () => ipcRenderer.invoke('ari:bootstrap:get'),
  continueBootstrapLocal: () => ipcRenderer.invoke('ari:bootstrap:continue-local'),
  recycleBackend: profile => ipcRenderer.invoke('ari:backend:recycle', profile),
  resetBootstrap: () => ipcRenderer.invoke('ari:bootstrap:reset'),
  repairBootstrap: () => ipcRenderer.invoke('ari:bootstrap:repair'),
  cancelBootstrap: () => ipcRenderer.invoke('ari:bootstrap:cancel'),
  onBootstrapEvent: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('ari:bootstrap:event', listener)

    return () => ipcRenderer.removeListener('ari:bootstrap:event', listener)
  },
  getVersion: () => ipcRenderer.invoke('ari:version'),
  relaunchApp: () => ipcRenderer.invoke('ari:app:relaunch'),
  getMachineProfile: () => ipcRenderer.invoke('ari:machine:profile'),
  getRemoteDisplayReason: () => ipcRenderer.invoke('ari:get-remote-display-reason'),
  uninstall: {
    summary: () => ipcRenderer.invoke('ari:uninstall:summary'),
    run: mode => ipcRenderer.invoke('ari:uninstall:run', { mode })
  },
  updates: {
    check: opts => ipcRenderer.invoke('ari:updates:check', opts),
    apply: opts => ipcRenderer.invoke('ari:updates:apply', opts),
    getBranch: () => ipcRenderer.invoke('ari:updates:branch:get'),
    setBranch: name => ipcRenderer.invoke('ari:updates:branch:set', name),
    onProgress: callback => {
      const listener = (_event, payload) => callback(payload)
      ipcRenderer.on('ari:updates:progress', listener)

      return () => ipcRenderer.removeListener('ari:updates:progress', listener)
    }
  },
  themes: {
    fetchMarketplace: id => ipcRenderer.invoke('ari:vscode-theme:fetch', id),
    searchMarketplace: query => ipcRenderer.invoke('ari:vscode-theme:search', query)
  },
  // Find-in-page (Ctrl/Cmd+F): delegates to Electron's
  // webContents.findInPage on the IPC sender's window so a Cmd+F pressed
  // in a secondary session window searches THAT window, not the primary.
  // `onFoundInPage` returns the unsubscribe fn; the renderer wires it via
  // `initFindInPageListener` in store/find-in-page.ts and tears it down
  // when the FindBar unmounts.
  findInPage: (query, options) => ipcRenderer.invoke('ari:find-in-page', query, options),
  stopFindInPage: () => ipcRenderer.invoke('ari:stop-find-in-page'),
  onFoundInPage: callback => {
    const listener = (_event, result) => callback(result)
    ipcRenderer.on('ari:found-in-page', listener)

    return () => ipcRenderer.removeListener('ari:found-in-page', listener)
  },
  // Main-process `before-input-event` forwards Ctrl/Cmd+F here so renderer
  // can open the FindBar even when the GTK compositor has already grabbed
  // the chord at the windowing layer (#81727).
  onOpenFindBarRequested: callback => {
    const listener = () => callback()
    ipcRenderer.on('ari:open-find-bar', listener)

    return () => ipcRenderer.removeListener('ari:open-find-bar', listener)
  }
})
