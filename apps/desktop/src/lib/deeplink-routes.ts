
export interface DeepLinkPayload {
  kind: string
  name: string
  params: Record<string, string>
}

export type DeepLinkAction =
  | { type: 'composer-blueprint'; name: string; params: Record<string, string> }
  | { type: 'connection-done'; op: string; status: string }
  | { type: 'ignore' }

export function resolveDeepLinkAction(payload: DeepLinkPayload | null | undefined): DeepLinkAction {
  if (!payload?.kind) {
    return { type: 'ignore' }
  }

  if (payload.kind === 'blueprint' && payload.name) {
    return { type: 'composer-blueprint', name: payload.name, params: payload.params || {} }
  }

  // The browser leg of a connection came back (ari://connections/done?op=…&status=…). The op id
  // names the operation to show; the status is carried but never moves a row, because the link is
  // whatever the user's browser was pointed at.
  if (payload.kind === 'connections' && payload.name === 'done') {
    const op = (payload.params?.op || '').trim()

    return op ? { type: 'connection-done', op, status: (payload.params?.status || '').trim() } : { type: 'ignore' }
  }

  return { type: 'ignore' }
}
