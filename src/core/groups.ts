import type { GroupMetadata, WASocket } from 'baileys'

/** Cache metadata grup (juga dipakai Baileys lewat cachedGroupMetadata). */
export class GroupCache {
  private readonly cache = new Map<string, { data: GroupMetadata; exp: number }>()
  constructor(private readonly ttlMs = 5 * 60_000) {}

  peek(jid: string): GroupMetadata | undefined {
    const hit = this.cache.get(jid)
    return hit && hit.exp > Date.now() ? hit.data : undefined
  }

  set(jid: string, data: GroupMetadata): void {
    this.cache.set(jid, { data, exp: Date.now() + this.ttlMs })
  }

  invalidate(jid: string): void {
    this.cache.delete(jid)
  }

  async get(sock: WASocket, jid: string): Promise<GroupMetadata> {
    const hit = this.peek(jid)
    if (hit) return hit
    const data = await sock.groupMetadata(jid)
    this.set(jid, data)
    return data
  }
}

type LooseParticipant = { id?: string; lid?: string; phoneNumber?: string; admin?: string | null }

/** Cek apakah salah satu id (PN/LID) adalah admin di grup. */
export function isGroupAdmin(meta: GroupMetadata, ids: string[]): boolean {
  const wanted = new Set(ids.filter(Boolean))
  return (meta.participants as LooseParticipant[]).some(
    (p) => Boolean(p.admin) && [p.id, p.lid, p.phoneNumber].some((x) => x && wanted.has(x))
  )
}
