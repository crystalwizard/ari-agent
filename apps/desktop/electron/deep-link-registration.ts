/**
 * Whether this process should register itself as the OS handler for the
 * ari:// scheme at startup.
 *
 * Default is true (unchanged upstream behavior). An instance that must not take
 * over the scheme from another Ari install (e.g. a second, separately owned
 * install on the same Windows user) sets ARI_DESKTOP_SKIP_PROTOCOL_REGISTRATION=1.
 */
export function shouldRegisterDeepLinkProtocol(env: Record<string, string | undefined>): boolean {
  return env.ARI_DESKTOP_SKIP_PROTOCOL_REGISTRATION !== '1'
}
