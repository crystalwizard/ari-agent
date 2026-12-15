/**
 * The catalog plugins the onboarding card offers beside the hosted connectors (NS-960 D1, D4).
 *
 * The backend decides which entries are curated (`onboarding: true`) and which this OS runs, and judges
 * each app from the plugin's pinned declaration (`plugins.manage action=onboarding`). The card only
 * orders and draws them. A failed or missing RPC is an empty list: the connectors half still works.
 */
import type { OnboardingCatalogPlugin } from '@ari/shared'
import { useQuery } from '@tanstack/react-query'

import { queryClient } from '@/lib/query-client'

export type OnboardingPlugin = OnboardingCatalogPlugin

/** A plugin whose app is not on this machine stays pickable; the row says what is missing (D5). */
export const pluginNeedsApp = (plugin: OnboardingPlugin): boolean => plugin.app_state === 'missing_app'

// Outside plugins cannot be installed, so there is nothing to offer beside the hosted connectors.
async function readOnboardingPlugins(_storedId: string): Promise<OnboardingPlugin[]> {
  return []
}

const pluginsKey = (storedId: null | string) => ['onboarding', 'plugins.manage:onboarding', storedId] as const

/** Started with the guide session, like the connector read. */
export function prefetchOnboardingPlugins(storedId: string): void {
  void queryClient.prefetchQuery({
    queryFn: () => readOnboardingPlugins(storedId),
    queryKey: pluginsKey(storedId),
    staleTime: Infinity
  })
}

/** Cached per session like the connector read, so the card's remounts keep the rows. */
export function useOnboardingPlugins(storedId: null | string): OnboardingPlugin[] {
  const query = useQuery({
    enabled: Boolean(storedId),
    queryFn: () => readOnboardingPlugins(storedId!),
    queryKey: pluginsKey(storedId),
    staleTime: Infinity
  })

  return query.data ?? []
}
