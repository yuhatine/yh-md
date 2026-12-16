import { Boom } from '@hapi/boom'
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  type WAVersion
} from 'baileys'
import qrcode from 'qrcode-terminal'
import { handleMessage } from './handler.js'
import type { Runtime } from './runtime.js'
import { sleep } from './utils.js'

let attempts = 0
let firstOpen = true
// Di scope modul (bukan di dalam connect) supaya reconnect tidak me-reset
// status pairing dan langsung meminta code baru lagi.
let pairingRequested = false
let pairingRetryAt = 0

async function resolveVersion(rt: Runtime): Promise<WAVersion> {
  if (rt.config.waVersion) return rt.config.waVersion
  try {
    const { version } = await fetchLatestBaileysVersion()
    return version
  } catch (err) {
    rt.logger.warn({ err }, 'Gagal mengambil versi WA terbaru, memakai default Baileys')
    return undefined as unknown as WAVersion
  }
}

function formatPairingCode(code: string): string {
  return code.match(/.{1,4}/g)?.join('-') ?? code
}

// WhatsApp menolak permintaan pairing code dengan 429 "rate-overlimit" bila
// code diminta terlalu sering. Retry cepat hanya akan memperpanjang limit itu.
function isRateLimited(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { message?: string; data?: unknown; output?: { statusCode?: unknown } }
  return e.message?.includes('rate-overlimit') === true || e.data === 429 || e.output?.statusCode === 429
}

export async function connect(rt: Runtime): Promise<void> {
  const { config, logger } = rt
  const { state, saveCreds } = rt.auth.load()
  const version = await resolveVersion(rt)
  if (version) rt.waVersion = [...version]

  const sock = makeWASocket({
    ...(version ? { version } : {}),
    logger: rt.baileysLogger,
    browser: Browsers[config.browser.platform](config.browser.name),
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, rt.baileysLogger)
    },
    markOnlineOnConnect: config.alwaysOnline,
    syncFullHistory: false,
    generateHighQualityLinkPreview: false,
    cachedGroupMetadata: async (jid) => rt.groups.peek(jid),
    // tanpa message store: retry pesan gagal tidak bisa dikirim ulang
    getMessage: async () => undefined
  })
  rt.sock = sock
  rt.registry.setupAll(sock, rt)

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr && !sock.authState.creds.registered) {
      if (config.pairing.type === 'qr') {
        logger.info('📱 Scan QR berikut: WhatsApp → Perangkat Tertaut → Tautkan Perangkat')
        qrcode.generate(qr, { small: true })
      } else if (!pairingRequested && Date.now() >= pairingRetryAt) {
        pairingRequested = true
        try {
          const code = await sock.requestPairingCode(config.bot.number, config.pairing.customCode)
          logger.info(`🔑 Pairing code untuk ${config.bot.number}: ${formatPairingCode(code)}`)
          logger.info('   WhatsApp → Perangkat Tertaut → Tautkan dengan nomor telepon')
        } catch (err) {
          pairingRequested = false
          // Jangan minta ulang pada QR berikutnya: tunda lama untuk 429,
          // sebentar untuk error lain. Restart bot juga tidak mempercepat ini.
          const rateLimited = isRateLimited(err)
          const waitMs = rateLimited ? 30 * 60_000 : 60_000
          pairingRetryAt = Date.now() + waitMs
          if (rateLimited) {
            logger.error(
              { err, retryInSec: waitMs / 1000 },
              'WhatsApp membatasi pairing code (rate-overlimit/429). Bot berhenti meminta code baru; tunggu batas ini pulih dan jangan restart berulang, atau ganti pairing.type ke "qr" di yhmd.config.ts'
            )
          } else {
            logger.error({ err, retryInSec: waitMs / 1000 }, 'Gagal meminta pairing code')
          }
        }
      }
    }

    if (connection === 'open') {
      attempts = 0
      rt.connectedAt = Date.now()
      logger.info(`✅ Terhubung sebagai ${sock.user?.id ?? config.bot.number}`)
      if (firstOpen && config.notifyOwnerOnStart) {
        const owner = config.owners[0]
        if (owner) {
          void sock
            .sendMessage(`${owner.number}@s.whatsapp.net`, { text: `✅ ${config.bot.name} online.` })
            .catch(() => undefined)
        }
      }
      firstOpen = false
    }

    if (connection === 'close') {
      rt.connectedAt = null
      const code = (lastDisconnect?.error as Boom | undefined)?.output?.statusCode
      if (code === DisconnectReason.loggedOut) {
        logger.warn('🚪 Sesi logout. Menghapus sesi lama, siapkan pairing ulang...')
        rt.auth.clear()
        await sleep(2000)
        return void connect(rt)
      }
      if (code === DisconnectReason.restartRequired) {
        logger.info('🔁 Restart diperlukan, menyambung ulang...')
        return void connect(rt)
      }
      attempts++
      const delay = Math.min(30_000, 2000 * attempts)
      logger.warn(`⚠️ Koneksi terputus (kode ${code ?? '?'}). Mencoba lagi dalam ${delay / 1000}s...`)
      await sleep(delay)
      void connect(rt)
    }
  })

  sock.ev.on('groups.update', (updates) => updates.forEach((u) => u.id && rt.groups.invalidate(u.id)))
  sock.ev.on('group-participants.update', ({ id }) => rt.groups.invalidate(id))

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type !== 'notify') return
    for (const raw of messages) {
      handleMessage(rt, raw).catch((err) => logger.error({ err }, 'Handler error'))
    }
  })
}
