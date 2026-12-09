/** Fetch JSON + lempar Error berisi pesan dari API. */
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) }
  })
  const data = (await res.json().catch(() => ({}))) as unknown
  if (!res.ok) {
    const message = (data as { error?: string }).error ?? `HTTP ${res.status}`
    throw new Error(message)
  }
  return data as T
}
