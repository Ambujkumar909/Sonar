// =============================================================
//  Sonar — multi-session Baileys manager (READ-ONLY)
//  - One Baileys socket per session, each with its own auth dir.
//  - Never sends a message, receipt, or presence. Pure observer.
//  - Self-healing: classified reconnects + watchdog, quick retries, then back-off capped at 30 min.
// =============================================================
const QR = require('qrcode')
const pino = require('pino')

const baileys = require('@whiskeysockets/baileys')
const makeWASocket = baileys.default
const { Browsers } = baileys

// WhatsApp bumps its Web protocol version regularly; connecting with a stale
// version gets the stream rejected (405). Fetch the current version at startup,
// and fetch it AGAIN whenever WhatsApp answers 405 (at most once a minute):
// a long-running process otherwise keeps a version WhatsApp has since retired
// and every reconnect fails until someone restarts the app.
// A failed lookup never replaces a good version (Baileys answers a failed fetch
// with its own older built-in version, which is exactly what gets rejected).
const WA_VERSION = { fetch: () => baileys.fetchLatestBaileysVersion(), refreshMs: 60000 }
let _waVersion // undefined = not tried; null = lookup failed; [..] = version
let _waVersionAt = 0
async function getWaVersion({ refresh = false } = {}) {
  if (_waVersion !== undefined) {
    if (!refresh && _waVersion !== null) return _waVersion
    if (Date.now() - _waVersionAt < WA_VERSION.refreshMs) return _waVersion
  }
  _waVersionAt = Date.now()
  try {
    const r = await WA_VERSION.fetch()
    if (Array.isArray(r?.version) && !r.error) _waVersion = r.version
    else if (_waVersion === undefined) _waVersion = null
  } catch { if (_waVersion === undefined) _waVersion = null }
  return _waVersion
}

const cfg = require('./config')
const store = require('./store')
const textlog = require('./textlog')
const { usePostgresAuthState } = require('./waauth')
const { classify, backoff, fmtDelay } = require('./reconnect')
const captureAlert = require('./captureAlert')

const SILENT = pino({ level: 'silent' })

function nowSec() { return Math.floor(Date.now() / 1000) }

function extractType(message) {
  const k = Object.keys(message || {})[0] || 'unknown'
  return k.replace(/Message$/, '')
}

function extractText(message) {
  if (!message) return ''
  return (
    message.conversation ||
    message.extendedTextMessage?.text ||
    message.imageMessage?.caption ||
    message.videoMessage?.caption ||
    message.documentMessage?.caption ||
    message.buttonsResponseMessage?.selectedDisplayText ||
    message.listResponseMessage?.title ||
    message.templateButtonReplyMessage?.selectedDisplayText ||
    (message.reactionMessage ? `[reaction ${message.reactionMessage.text}]` : '') ||
    (message.audioMessage ? '[voice/audio]' : '') ||
    (message.stickerMessage ? '[sticker]' : '') ||
    (message.locationMessage ? '[location]' : '') ||
    (message.contactMessage ? '[contact card]' : '') ||
    '[non-text message]'
  )
}

// The contextInfo of whichever message type carries it (text, caption, …).
function contextOf(message) {
  for (const v of Object.values(message || {})) if (v && typeof v === 'object' && v.contextInfo) return v.contextInfo
  return null
}
const userOf = (jid) => String(jid || '').split('@')[0].split(':')[0]

function hasMedia(message) {
  return !!(message?.imageMessage || message?.videoMessage ||
    message?.audioMessage || message?.documentMessage || message?.stickerMessage)
}

class SessionManager {
  /** @param {(event:string, payload:any)=>void} emit */
  constructor(emit) {
    this.emit = emit || (() => {})
    this.sessions = new Map() // id -> session state
    this.licenseHeld = false  // when true: NO session may run (license inactive)
    this.licenseStatus = 'unknown'
    this.startSupervisor()
  }

  // License enforcement: held = stop every session; released = resume them.
  async setLicenseHeld(held, status) {
    this.licenseStatus = status
    this.emit('license', { status })
    if (held === this.licenseHeld) { this.pushSessions(); return }
    this.licenseHeld = held
    if (held) {
      this.log('*', 'warn', 'license', `License ${status} — all sessions stopped`)
      for (const s of this.sessions.values()) {
        s.terminated = true // prevent the socket-close handler from flipping status off 'held'
        clearTimeout(s.reconnectTimer); clearInterval(s.watchdog); s.reconnectTimer = null
        try { s.sock?.end?.(new Error('license-hold')) } catch {}
        s.status = 'held'; store.setSessionStatus(s.id, 'held')
      }
    } else {
      this.log('*', 'success', 'license', 'License active — resuming sessions')
      for (const row of await store.allSessions()) {
        if (row.status === 'stopped') continue
        this.start(row.id).catch(() => {})
      }
    }
    this.pushSessions()
  }

  // Global backstop: independently of every per-session timer, sweep all
  // sessions and revive any that has drifted out of an active state.
  // Guarantees recovery even if an unexpected exception killed the chain.
  startSupervisor() {
    clearInterval(this._supervisor)
    this._supervisor = setInterval(() => {
      this.checkCaptureAlerts()
      if (this.licenseHeld) return // nothing runs while license is inactive
      for (const s of this.sessions.values()) {
        if (s.terminated) continue
        const idle = Date.now() - (s.lastActivity || 0)
        const active = s.status === 'open' || s.status === 'qr'
        const pending = !!s.reconnectTimer
        if (!active && !pending && idle > 60000) {
          this.log(s.id, 'warn', 'supervisor', `Idle in "${s.status}" for ${Math.round(idle / 1000)}s — reviving`)
          this.scheduleStart(s.id, 800)
        }
      }
    }, 25000)
  }

  scheduleStart(id, delay) {
    if (this.licenseHeld) return // license inactive — do not (re)start anything
    const s = this.sessions.get(id)
    if (!s || s.terminated) return
    clearTimeout(s.reconnectTimer)
    s.nextRetryAt = Date.now() + delay
    s.reconnectTimer = setTimeout(() => {
      const cur = this.sessions.get(id)
      if (cur) { cur.reconnectTimer = null; cur.nextRetryAt = null }
      this.start(id).catch((e) => {
        this.log(id, 'error', 'start-fail', `Start threw: ${e?.message || e} — retrying`)
        this.scheduleStart(id, Math.min(cfg.RECONNECT.maxDelayMs, 5000))
      })
    }, delay)
  }

  // ---- lifecycle --------------------------------------------------------
  async list() {
    const rows = await store.allSessions()
    return rows.map((s) => {
      const live = this.sessions.get(s.id)
      return {
        ...s,
        live: live ? live.status : 'offline',
        hasQr: !!live?.qrDataUrl, // QR itself fetched per-session via getQr (keeps /state small)
        attempt: live?.attempt || 0,
        nextRetryAt: live?.reconnectTimer ? live.nextRetryAt : null,
        lastActivity: live?.lastActivity || null,
      }
    })
  }

  // broadcast the session list to dashboards (fire-and-forget)
  pushSessions() { this.list().then((l) => this.emit('sessions', l)).catch(() => {}) }

  // QR for a single session (fetched on demand, never broadcast in bulk)
  getQr(id) { return this.sessions.get(id)?.qrDataUrl || null }

  async createSession(id, name, ownerUserId = null) {
    id = (id || ('s' + Date.now())).replace(/[^a-z0-9_-]/gi, '')
    name = name || id
    await store.upsertSession({ id, name, status: 'starting', watch_all: cfg.DEFAULT_WATCH_ALL_GROUPS ? 1 : 0, created_at: Date.now(), owner_user_id: ownerUserId })
    this.log(id, 'info', 'create', `Session "${name}" created`)
    await this.start(id)
    return id
  }

  async deleteSession(id) {
    const s = this.sessions.get(id)
    if (s) {
      s.terminated = true
      clearTimeout(s.reconnectTimer)
      clearInterval(s.watchdog)
      try { s.sock?.end?.(new Error('deleted')) } catch {}
      this.sessions.delete(id)
    }
    await store.deleteSession(id) // also clears wa_auth, chats, messages, grants
    this.log(id, 'warn', 'delete', 'Session deleted')
    this.pushSessions()
  }

  // User-initiated stop. The ONLY way auto-reconnect is disabled.
  // Credentials are PRESERVED on disk — resume reconnects with no re-scan.
  stopSession(id) {
    let s = this.sessions.get(id)
    if (!s) {
      s = { id, groupCache: new Map() }
      this.sessions.set(id, s)
    }
    s.terminated = true
    s.userStopped = true
    clearTimeout(s.reconnectTimer)
    clearInterval(s.watchdog)
    s.reconnectTimer = null
    try { s.sock?.end?.(new Error('user-stop')) } catch {}
    this.log(id, 'warn', 'stop', 'Stopped by user — auto-reconnect disabled (creds kept)')
    this.setStatus(id, 'stopped')
  }

  // Resume a stopped session — uses the creds already on disk.
  resumeSession(id) {
    const s = this.sessions.get(id)
    if (s) { s.terminated = false; s.userStopped = false; s.attempt = 0 }
    this.log(id, 'info', 'resume', 'Resumed by user')
    this.start(id).catch(() => this.scheduleStart(id, 3000))
  }

  async logout(id) {
    // wipe creds so next start shows a fresh QR (does NOT send a logout to WA)
    await store.waClear(id)
    this.log(id, 'warn', 'reauth', 'Credentials cleared — restart to re-pair')
    store.setSessionStatus(id, 'idle')
  }

  // ---- the connection itself -------------------------------------------
  async start(id) {
    let s = this.sessions.get(id)
    if (!s) {
      s = { id, status: 'starting', attempt: 0, lastActivity: Date.now(), groupCache: new Map() }
      this.sessions.set(id, s)
    }
    s.terminated = false
    clearTimeout(s.reconnectTimer)
    s.reconnectTimer = null; s.nextRetryAt = null
    s.lastActivity = Date.now()

    if (this.licenseHeld) { this.setStatus(id, 'held'); return } // gated by license

    try {
      const { state, saveCreds } = await usePostgresAuthState(id) // creds/keys in Postgres
      s.saveCreds = saveCreds

      const before = _waVersion
      const version = await getWaVersion({ refresh: !!s.refreshVersion }) // current WA Web version
      if (s.refreshVersion && version && String(version) !== String(before)) {
        this.log(id, 'info', 'wa-version', `WhatsApp version updated to ${version.join('.')} — reconnecting with it`)
      }
      s.refreshVersion = false
      const sock = makeWASocket({
        auth: state,
        ...(version ? { version } : {}),
        logger: SILENT,
        browser: Browsers ? Browsers.appropriate('Desktop') : ['Sonar', 'Chrome', '121.0'],
        markOnlineOnConnect: cfg.MARK_ONLINE,     // stay invisible
        syncFullHistory: cfg.SYNC_FULL_HISTORY,
        getMessage: async () => undefined,        // read-only: nothing to resend
      })
      s.sock = sock
      this.setStatus(id, 'connecting')

      sock.ev.on('creds.update', saveCreds)
      sock.ev.on('connection.update', (u) => this.onConnection(id, u))
      sock.ev.on('messages.upsert', (u) => this.onMessages(id, u))
      sock.ev.on('messaging-history.set', (u) => this.onHistory(id, u))
      sock.ev.on('contacts.upsert', (cs) => this.onContacts(id, cs))
      sock.ev.on('contacts.update', (cs) => this.onContacts(id, cs))
      sock.ev.on('groups.upsert', (gs) => this.onGroups(id, gs, true))
      sock.ev.on('groups.update', (gs) => this.onGroups(id, gs, false))
      sock.ev.on('group-participants.update', (u) => this.onGroupParticipants(id, u))
      sock.ev.on('chats.upsert', (cs) => this.onChats(id, cs))

      this.armWatchdog(id)
    } catch (e) {
      // Never let a startup exception kill the session — reschedule.
      s.attempt = (s.attempt || 0) + 1
      const delay = backoff(s.attempt, cfg.RECONNECT, 4000)
      this.log(id, 'error', 'start-exc', `Startup error: ${e?.message || e} — retry #${s.attempt} in ${fmtDelay(delay)}`)
      this.setStatus(id, 'reconnecting')
      this.scheduleStart(id, delay)
    }
  }

  async onConnection(id, update) {
    const s = this.sessions.get(id)
    if (!s) return
    // ignore late/async events for a stopped or license-held session
    // (e.g. a trailing QR from a socket we just ended would flip status off 'held')
    if (s.terminated || this.licenseHeld) return
    const { connection, lastDisconnect, qr } = update
    s.lastActivity = Date.now()

    if (qr) {
      s.qrDataUrl = await QR.toDataURL(qr, { margin: 1, width: 320 })
      const fresh = s.status !== 'qr'
      s.awaitingScan = true
      this.setStatus(id, 'qr')
      // WhatsApp refreshes the code every ~20s: log only the first one of each pairing round
      if (fresh) this.log(id, 'info', 'qr', 'QR ready — scan via WhatsApp ▸ Linked Devices')
      this.emit('qr', { id, qr: s.qrDataUrl })
    }

    if (connection === 'open') {
      s.attempt = 0
      s.awaitingScan = false
      s.qrDataUrl = null
      s.openedAt = Date.now() // used to suppress new-group alerts during initial sync
      const me = s.sock?.user
      store.touchOpen(id)
      store.setSessionMeta({
        id,
        phone: me?.id?.split(':')[0] || null,
        platform: me?.platform || null,
        pushname: me?.name || me?.notify || null,
      })
      this.setStatus(id, 'open')
      this.log(id, 'success', 'open', `Connected${me?.name ? ' as ' + me.name : ''}`)
    } else if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode
        ?? lastDisconnect?.error?.output?.payload?.statusCode
      store.touchClose(id)
      await this.handleClose(id, code)
    } else if (connection === 'connecting') {
      this.setStatus(id, 'connecting')
    }
  }

  async handleClose(id, code) {
    const s = this.sessions.get(id)
    if (!s || s.terminated) return
    const decision = classify(code)
    const qrExpired = s.status === 'qr' && code === 408 // 515 right after a scan is the normal pairing restart
    this.log(id, qrExpired ? 'info' : decision.action === 'reconnect' ? 'warn' : 'error', String(decision.code),
      qrExpired ? 'QR expired without a scan — a new one comes with the next retry (or press Restart)' : decision.reason)
    s.lastClose = decision
    if (code === 405) s.refreshVersion = true // usually a retired WA version: look up the current one before retrying

    if (decision.action === 'reauth') {
      s.awaitingScan = true
      await this.logout(id)
      this.setStatus(id, 'reauth')
      s.attempt = 0
      this.scheduleStart(id, 1500) // immediately come back up and surface a fresh QR
      return
    }

    // reconnect — forever: a few quick tries, then waits doubling up to 30 min
    s.attempt = (s.attempt || 0) + 1
    const delay = backoff(s.attempt, cfg.RECONNECT, decision.minDelay || 0)
    this.setStatus(id, 'reconnecting')
    const slow = s.attempt > cfg.RECONNECT.fastTries
    this.log(id, 'info', 'retry', `Reconnect attempt #${s.attempt} in ${fmtDelay(delay)}${slow ? ' (backing off)' : ''}`)
    this.scheduleStart(id, delay)
  }

  // ---- watchdog: guarantees we never get silently stuck ----------------
  armWatchdog(id) {
    const s = this.sessions.get(id)
    if (!s) return
    clearInterval(s.watchdog)
    s.watchdog = setInterval(() => {
      const cur = this.sessions.get(id)
      if (!cur || cur.terminated) return
      const idle = Date.now() - (cur.lastActivity || 0)
      const ws = cur.sock?.ws
      const wsState = ws?.readyState // 0 connecting 1 open 2 closing 3 closed

      // stuck "connecting" too long -> force a clean restart
      if ((cur.status === 'connecting' || cur.status === 'reconnecting') && !cur.reconnectTimer &&
          idle > cfg.RECONNECT.connectingTimeoutMs) {
        this.log(id, 'warn', 'watchdog', 'Stuck connecting — forcing restart')
        this.forceRestart(id)
        return
      }
      // socket says open but underlying ws is dead -> restart
      if (cur.status === 'open' && wsState !== undefined && wsState !== 1) {
        this.log(id, 'warn', 'watchdog', `Dead socket (ws=${wsState}) — restarting`)
        this.forceRestart(id)
        return
      }
    }, cfg.RECONNECT.watchdogMs)
  }

  // manual = a person pressed Restart / New QR: skip any backoff and start the quick tries over.
  forceRestart(id, { manual = false } = {}) {
    const s = this.sessions.get(id)
    if (!s) { if (manual) this.start(id).catch(() => this.scheduleStart(id, 3000)); return }
    try { s.sock?.end?.(new Error(manual ? 'manual-restart' : 'watchdog-restart')) } catch {}
    s.attempt = manual ? 0 : Math.max(1, s.attempt)
    this.scheduleStart(id, 800)
  }

  // ---- data handlers ----------------------------------------------------
  async resolveGroupName(id, jid) {
    const s = this.sessions.get(id)
    if (s?.groupCache.has(jid)) return s.groupCache.get(jid)
    try {
      const meta = await s.sock.groupMetadata(jid)
      s.groupCache.set(jid, meta.subject)
      this.learnLids(id, meta.participants)
      store.upsertGroup({
        session_id: id, jid, subject: meta.subject,
        description: meta.desc || '', owner: meta.owner || '',
        participants: meta.participants?.length || 0,
        created_at: (meta.creation || 0) * 1000,
      })
      return meta.subject
    } catch {
      return jid.split('@')[0]
    }
  }

  // Group members can carry both a privacy id (@lid) and a phone number: keep the pair.
  learnLids(id, participants) {
    for (const p of participants || []) {
      const lid = [p.id, p.lid].find((j) => String(j || '').endsWith('@lid'))
      const pn = [p.phoneNumber, p.id].find((j) => String(j || '').endsWith('@s.whatsapp.net'))
      if (lid && pn) store.setLid(id, userOf(lid), userOf(pn))
    }
  }

  // Phone number behind a privacy id (LID), or null if WhatsApp hasn't revealed it.
  async phoneForLid(id, lidUser) {
    const s = this.sessions.get(id)
    try {
      const pn = await s?.sock?.signalRepository?.lidMapping?.getPNForLID(lidUser + '@lid')
      if (pn) return userOf(pn)
    } catch {}
    return store.getLid(id, lidUser)
  }

  // WhatsApp sends "@mentions" as privacy ids ("@243812509167705"); show the phone number instead.
  async resolveMentions(id, text) {
    if (!text || !/@\d{6,}/.test(text)) return text
    const found = new Map()
    for (const [, d] of text.matchAll(/@(\d{6,})/g)) {
      if (!found.has(d)) found.set(d, await this.phoneForLid(id, d)) // a real phone number has no mapping, so it stays as typed
    }
    return text.replace(/@(\d{6,})/g, (m, d) => (found.get(d) ? '@' + found.get(d) : m))
  }

  // Live-fetch every group the linked account participates in (read-only query —
  // queries group metadata, never sends a message/receipt). Used by the
  // Watchlist "pick a group" dropdown so users don't have to type exact names.
  async listLiveGroups(id) {
    const s = this.sessions.get(id)
    if (!s || !s.sock || s.status !== 'open') {
      const e = new Error('Session not connected'); e.code = 'NOT_CONNECTED'; throw e
    }
    const map = await s.sock.groupFetchAllParticipating()
    for (const g of Object.values(map || {})) this.learnLids(id, g.participants)
    const groups = Object.values(map || {}).map((g) => ({
      jid: g.id,
      subject: g.subject || g.id.split('@')[0],
      participants: g.participants?.length || g.size || 0,
    })).sort((a, b) => a.subject.localeCompare(b.subject))
    for (const g of groups) {
      s.groupCache?.set(g.jid, g.subject)
      store.upsertGroup({
        session_id: id, jid: g.jid, subject: g.subject,
        description: '', owner: '', participants: g.participants, created_at: 0,
      })
    }
    return groups
  }

  async onMessages(id, { messages, type }) {
    if (type !== 'notify') return
    const s = this.sessions.get(id)
    if (!s) return
    s.lastActivity = Date.now()
    const sess = await store.getSession(id)
    const watchAll = sess ? !!sess.watch_all : true
    const watch = await store.listWatch(id)
    const groupWatch = watch.filter((w) => w.kind === 'group').map((w) => w.value)
    const numberWatch = watch.filter((w) => w.kind === 'number').map((w) => w.value.replace(/\D/g, ''))
    const keywords = (await store.listKeywords()).map((k) => k.word.toLowerCase())

    for (const msg of messages) {
      if (!msg.message) continue
      const jid = msg.key.remoteJid
      if (!jid) continue
      const isGroup = jid.endsWith('@g.us')
      const isStatus = jid === 'status@broadcast'
      if (isStatus) continue

      let chatName, watchKey, storeJid, fileBase
      if (isGroup) {
        chatName = await this.resolveGroupName(id, jid)
        // STRICT listen-only: unless Watch-all is on, the group MUST be listed.
        if (!watchAll && !groupWatch.includes(chatName)) continue
        watchKey = 'g:' + chatName
        storeJid = jid
        fileBase = chatName
      } else {
        // Direct chat — captures BOTH directions (their messages AND yours).
        // WhatsApp may deliver the chat as a privacy id (@lid) instead of the
        // phone, and outgoing messages often carry only the @lid, so we gather
        // every candidate AND learn @lid<->phone so both directions match.
        const cand = []
        const addNum = (v) => {
          if (!v) return
          const d = String(v).split('@')[0].split(':')[0].replace(/\D/g, '')
          if (d.length >= 6 && !cand.includes(d)) cand.push(d)
        }
        addNum(jid)
        addNum(msg.key.remoteJidAlt)
        addNum(msg.key.senderPn)
        addNum(msg.key.participantPn)
        addNum(msg.key.participant)
        // learn @lid -> phone whenever a message carries both forms
        const lidKey = String(jid).endsWith('@lid') ? String(jid).split('@')[0] : null
        const phoneCand = cand.find((c) => c.length >= 8)
        if (lidKey && phoneCand) await store.setLid(id, lidKey, phoneCand)
        if (lidKey) { const mapped = await store.getLid(id, lidKey); if (mapped) addNum(mapped) }
        const phone = cand.find((c) => c.length >= 8) || cand[0] || String(jid).split('@')[0]
        let matchedW = null
        if (!watchAll) {
          matchedW = numberWatch.find((w) => w && cand.some((c) =>
            c === w || (w.length >= 8 && c.endsWith(w)) || (c.length >= 8 && w.endsWith(c))))
          // Privacy: a message from a non-watchlisted number is silently ignored —
          // never logged to Health (we don't reveal who messaged whom).
          if (!matchedW) continue
        }
        // Label by the watchlist number so incoming + outgoing share ONE chat/file.
        const label = matchedW || phone
        storeJid = label + '@s.whatsapp.net'
        chatName = label
        watchKey = 'n:' + label
        fileBase = label // file is "<number>.txt" (groups keep their subject name)
      }

      const text = await this.resolveMentions(id, extractText(msg.message))
      const type2 = extractType(msg.message)
      const tsSec = Number(msg.messageTimestamp) || nowSec()
      const sender = msg.key.fromMe ? 'ME' : (msg.pushName || msg.key.participant?.split('@')[0] || chatName || 'unknown')
      const quotedMsg = contextOf(msg.message)?.quotedMessage
      const quoted = await this.resolveMentions(id, extractText(quotedMsg))

      // persist to DB
      const row = {
        msg_id: msg.key.id, session_id: id, chat_jid: storeJid, chat_name: chatName,
        is_group: isGroup ? 1 : 0, sender_jid: msg.key.participant || jid,
        sender_name: sender, from_me: msg.key.fromMe ? 1 : 0, type: type2,
        text, has_media: hasMedia(msg.message) ? 1 : 0,
        quoted_text: quoted === '[non-text message]' ? '' : quoted,
        ts: tsSec * 1000, created_at: Date.now(),
      }
      try { await store.insertMsg(row) } catch {}
      await store.upsertChat({
        session_id: id, jid: storeJid, name: chatName, is_group: isGroup ? 1 : 0,
        last_ts: tsSec * 1000, last_text: text, last_sender: sender, watch_key: watchKey,
      })

      // .txt is the PERMANENT full archive (groups AND direct chats). fileBase
      // is stable per conversation (group name, or direct_<phone>) so a contact
      // always lands in ONE file regardless of message direction.
      textlog.appendGroupLine({ groupName: fileBase, sender, text, tsSeconds: tsSec })

      // keyword alert — live toast only; message content is NOT written to the
      // Health/audit log (privacy: Health stays operational-events only).
      const hit = keywords.find((k) => k && text.toLowerCase().includes(k))
      if (hit) this.emit('alert', { id, keyword: hit, chatName, sender, text, ts: row.ts })

      // live push to dashboard
      this.emit('message', { sessionId: id, ...row })
    }
  }

  onHistory(id, { chats = [], contacts = [], messages = [] }) {
    const s = this.sessions.get(id)
    if (s) s.lastActivity = Date.now()
    // STRICT listen-only: do NOT import the phone's whole chat list.
    // Only contacts are kept (used to resolve names of watchlisted chats).
    for (const ct of contacts) {
      store.upsertContact({
        session_id: id, jid: ct.id, name: ct.name || ct.notify || '',
        notify: ct.notify || '', is_business: ct.isBusiness ? 1 : 0,
      })
    }
  }

  onContacts(id, contacts) {
    for (const ct of contacts || []) {
      if (!ct.id) continue
      store.upsertContact({
        session_id: id, jid: ct.id, name: ct.name || ct.verifiedName || '',
        notify: ct.notify || '', is_business: ct.isBusiness ? 1 : 0,
      })
    }
  }

  async onGroups(id, groups, isUpsert = false) {
    const s = this.sessions.get(id)
    // Only alert about a genuine new join: groups.upsert (not metadata updates),
    // after the initial post-connect sync settles, for a group we've never stored.
    const synced = isUpsert && s?.openedAt && (Date.now() - s.openedAt > 20000)
    for (const g of groups || []) {
      if (!g.id) continue
      if (g.subject && s) s.groupCache.set(g.id, g.subject)
      const isNew = synced ? !(await store.groupExists(id, g.id)) : false
      store.upsertGroup({
        session_id: id, jid: g.id, subject: g.subject || '',
        description: g.desc || '', owner: g.owner || '',
        participants: g.participants?.length || g.size || 0,
        created_at: (g.creation || 0) * 1000,
      })
      if (isNew && g.subject) {
        const participants = g.participants?.length || g.size || 0
        const ts = Date.now()
        this.log(id, 'info', 'group', `Added to new group "${g.subject}"`)
        // Persist so any admin sees it as pending, even if no dashboard was open.
        await store.addPendingGroup({ session_id: id, jid: g.id, subject: g.subject, participants, ts })
        this.emit('newgroup', { sessionId: id, jid: g.id, subject: g.subject, participants, ts })
      }
    }
    this.emit('groups', { id })
  }

  // A member joined/left a group — refresh the stored participant count in real time
  // so the watchlist "Members" column stays accurate without waiting for a live fetch.
  async onGroupParticipants(id, update) {
    try {
      const s = this.sessions.get(id)
      if (!s?.sock || !update?.id) return
      const meta = await s.sock.groupMetadata(update.id)
      if (!meta) return
      this.learnLids(id, meta.participants)
      store.upsertGroup({
        session_id: id, jid: update.id, subject: meta.subject || '',
        description: meta.desc || '', owner: meta.owner || '',
        participants: meta.participants?.length || meta.size || 0,
        created_at: (meta.creation || 0) * 1000,
      })
      this.emit('groups', { id })
    } catch {}
  }

  onChats(id) {
    // STRICT listen-only: ignore the phone's chat list. Chats are created only
    // when a watchlisted message is actually captured (see onMessages).
    const s = this.sessions.get(id)
    if (s) s.lastActivity = Date.now()
  }

  // ---- helpers ----------------------------------------------------------
  setStatus(id, status) {
    const s = this.sessions.get(id)
    if (s) { s.status = status; this.trackDowntime(s, status) }
    store.setSessionStatus(id, status)
    this.emit('status', { id, status })
    this.pushSessions()
  }

  // ---- capture-down alerts ---------------------------------------------
  // A session is "down" from the moment it leaves "open" until it is open again.
  // A user stop or an inactive license is deliberate, not an outage: it never starts an
  // alert. But once a "down" email has gone out, keep it in mind through the stop, so
  // people still get the "back" email when it connects (no reminders while stopped).
  trackDowntime(s, status, now = Date.now()) {
    if (status === 'open') {
      if (s.downAlertedAt && s.downSince) this.sendCaptureAlert(s, 'up', now, s.downSince)
      s.downSince = null; s.downAlertedAt = null
    } else if (status === 'stopped' || status === 'held') {
      if (!s.downAlertedAt) s.downSince = null
    } else if (!s.downSince) {
      s.downSince = now
    }
  }

  // Runs every 25s (supervisor): email once a session has been down ALERT_AFTER_MIN,
  // then a reminder every 6 hours while it stays down.
  checkCaptureAlerts(now = Date.now()) {
    if (!cfg.ALERT.emails.length) return
    for (const s of this.sessions.values()) {
      if (!s.downSince || s.userStopped || this.licenseHeld) continue
      const kind = s.downAlertedAt ? 'still' : 'down'
      const due = s.downAlertedAt ? now - s.downAlertedAt >= cfg.ALERT.repeatMs : now - s.downSince >= cfg.ALERT.afterMs
      if (!due) continue
      s.downAlertedAt = now
      this.sendCaptureAlert(s, kind, now, s.downSince)
    }
  }

  async sendCaptureAlert(s, kind, now, since) {
    try {
      const row = await store.getSession(s.id).catch(() => null)
      const r = await captureAlert.send(kind, {
        name: row?.name || row?.pushname || s.id, phone: row?.phone || '', status: s.awaitingScan ? 'qr' : s.status,
        since, now, lastReason: s.lastClose?.reason, attempts: s.attempt,
      })
      if (r.sent) this.log(s.id, 'info', 'alert', `Alert email sent (${kind === 'up' ? 'capture back' : 'capture down'}) to ${r.sent} recipient${r.sent === 1 ? '' : 's'}`)
    } catch (e) {
      this.log(s.id, 'error', 'alert', `Alert email failed: ${e?.message || e}`)
    }
  }

  log(id, level, code, message) {
    store.logEvent(id, level, code, message)
    this.emit('event', { sessionId: id, level, code, message, ts: Date.now() })
  }

  // restore all known sessions on server boot
  async restoreAll() {
    for (const row of await store.allSessions()) {
      // Respect a user-stopped session across restarts — keep it stopped.
      if (row.status === 'stopped') {
        this.sessions.set(row.id, {
          id: row.id, status: 'stopped', terminated: true, userStopped: true,
          attempt: 0, groupCache: new Map(), lastActivity: Date.now(),
        })
        this.log(row.id, 'info', 'boot', 'Session is user-stopped — leaving offline')
        continue
      }
      if (await store.waHasCreds(row.id)) {
        this.log(row.id, 'info', 'boot', 'Restoring session on startup (creds in Postgres)')
        this.start(row.id).catch(() => this.scheduleStart(row.id, 3000))
      } else if (row.phone) {
        // was linked before but WhatsApp unlinked it: show a QR again (and keep alerting)
        this.log(row.id, 'info', 'boot', 'Session needs a re-scan — showing a QR')
        this.start(row.id).catch(() => this.scheduleStart(row.id, 3000))
      } else {
        store.setSessionStatus(row.id, 'idle')
      }
    }
  }
}

module.exports = SessionManager
// test hooks: the version lookup and its cache
module.exports._waVersion = { WA_VERSION, getWaVersion, get: () => _waVersion, set: (v, at = 0) => { _waVersion = v; _waVersionAt = at } }
