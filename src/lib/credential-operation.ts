// Store only the request id, never passwords or the returned credential sheet.
// Keep it across refresh/cancel so an interrupted request can be recovered.
function key(actor: string, scope: string) {
  const school = document.cookie.split('; ').find(value => value.startsWith('intil_school=')) ?? 'primary'
  return `intil:credential-operation:${actor}:${school}:${scope}`
}
export function pendingCredentialOperation(actor: string, scope: string) {
  const storageKey = key(actor, scope)
  const existing = sessionStorage.getItem(storageKey)
  if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing
  const id = crypto.randomUUID()
  sessionStorage.setItem(storageKey, id)
  return id
}
export function finishCredentialOperation(actor: string, scope: string) {
  sessionStorage.removeItem(key(actor, scope))
}
