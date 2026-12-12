// =============================================================
//  Sonar — open requests, read from the chats with fixed rules (no AI).
//  Each WhatsApp group is one customer; every count is customers.
//    - a request opens when the customer side posts a genuine message:
//      greetings, thanks, "ok", emoji, stickers, voice notes and other
//      media without a caption do not count
//    - it closes when a document number with slashes is posted in that
//      group, e.g. "WS/DSO/26-27/14219" or "FC/SI26-27/22400" (needs a
//      letter and a digit, so dates like 12/08/2026 and links don't close)
//    - a new genuine message after the close opens a new request
//    - state is read over LOOKBACK_DAYS (15), so a request stays open until it
//      is closed, however old; one unanswered for over 15 days drops off
//    - new requests = customers who asked in the last REQUEST_DAYS (4)
//    - overdue = still open and waiting more than REQUEST_DAYS
//    - closed today = every customer that got such a number today: "recent"
//      if the request it closed was from the last 4 days, else "older"
// =============================================================
const store = require('./store')
const { marketCond } = require('./regions')

const REQUEST_DAYS = 4
const LOOKBACK_DAYS = 15
const DAY = 86400000

// ponytail: fixed word list, so a request phrased only in filler words ("ok sir done") is missed by design; extend the list if real requests slip through or filler gets counted.
const FILLER = new Set(`hi hii hiii hiiii hello helo hlo hey hy gm gn good morning mrng afternoon evening eve night day
ok okay okk okkk k kk ji jee sir sirji mam maam madam bhai bhaiya bhaiji dear all team
thanks thank thankyou thanku thnx thx tq ty you u welcome most noted note done received recd rcvd confirmed
yes yeah ya yup haan han ha ho hm hmm hmmm sure fine great nice good cool perfect super bye
namaste namaskar pranam ram radhe jai shree shri sri krishna suprabhat shubh ratri dhanyavad dhanyawad shukriya`.split(/\s+/))

// a token with 2+ slashes (spaces around them forgiven) that has a letter and a digit
const CLOSE_RX = /[A-Za-z0-9-]+(?:\s*\/\s*[A-Za-z0-9-]+){2,}/g
// the first such number in a message, spaces removed ("ws / dso / 26-27 / 1" -> "WS/DSO/26-27/1"), or ''
const closeId = (text) => ((String(text || '').replace(/\S*:\/\/\S*|www\.\S*/gi, ' ').match(CLOSE_RX) || [])
  .find((m) => /[A-Za-z]/.test(m) && /\d/.test(m)) || '').replace(/\s+/g, '').toUpperCase()
const isClose = (text) => !!closeId(text)

function isGenuine(text) {
  const t = String(text || '').trim()
  if (!t || /^\[[^\]]*\]$/.test(t)) return false // [sticker], [voice/audio], [reaction 👍], [non-text message]…
  const words = t.toLowerCase().match(/[a-z0-9ऀ-ॿ]+/g) || []
  return words.some((w) => !FILLER.has(w))
}

const IST_DAY = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

// rows: [{ text, ts, chat_name, chat_jid, from_me, is_group }] -> request view at `now`.
function requestView(rows, now = Date.now()) {
  const today = IST_DAY(now), since4 = now - REQUEST_DAYS * DAY, since15 = now - LOOKBACK_DAYS * DAY
  const seen = new Set(), by = new Map()
  for (const r of [...rows].sort((a, b) => Number(a.ts) - Number(b.ts))) {
    const ts = Number(r.ts)
    if (!Number(r.is_group) || ts < since15 || ts > now) continue
    const name = r.chat_name || String(r.chat_jid || '').split('@')[0]
    const key = `${name}\n${ts}\n${r.text}` // same group captured on two phones
    if (seen.has(key)) continue
    seen.add(key)
    const c = by.get(name) || { customer: name, asked4: false, closedToday: null, open: null }
    by.set(name, c)
    const id = closeId(r.text)
    if (id) {
      if (IST_DAY(ts) === today) {
        const kind = c.open && c.open.since >= since4 ? 'recent' : 'older'
        if (!c.closedToday) c.closedToday = { customer: name, id, ts, kind, more: 0 }
        else { c.closedToday.more++; if (kind === 'recent') c.closedToday.kind = 'recent' }
      }
      c.open = null
    } else if (!Number(r.from_me) && isGenuine(r.text)) {
      if (ts >= since4) c.asked4 = true
      if (!c.open) c.open = { since: ts, text: String(r.text).trim(), asks: 0 }
      c.open.asks++
      c.open.last = ts
    }
  }
  const all = [...by.values()]
  const open = all.filter((c) => c.open)
    .map((c) => ({ customer: c.customer, since: c.open.since, last: c.open.last, text: c.open.text, asks: c.open.asks,
      ageDays: Math.floor((now - c.open.since) / DAY), overdue: c.open.since < since4 }))
    .sort((a, b) => a.since - b.since)
  const closedToday = all.filter((c) => c.closedToday).map((c) => c.closedToday).sort((a, b) => b.ts - a.ts)
  return {
    days: REQUEST_DAYS, lookback: LOOKBACK_DAYS,
    requested: all.filter((c) => c.asked4).length,
    open, overdue: open.filter((x) => x.overdue).length,
    closedToday, closedTodayRecent: closedToday.filter((x) => x.kind === 'recent').length, closedTodayOlder: closedToday.filter((x) => x.kind === 'older').length,
  }
}

// Group chats of the last LOOKBACK_DAYS, whatever window the rest of the report uses.
async function openRequests({ ids, generatedAt = Date.now(), market } = {}) {
  if (Array.isArray(ids) && ids.length === 0) return requestView([], generatedAt)
  const p = [generatedAt - LOOKBACK_DAYS * DAY, generatedAt], conds = ['is_group = 1', 'ts >= $1', 'ts <= $2']
  if (Array.isArray(ids)) { p.push(ids); conds.push(`session_id = ANY($${p.length})`) }
  const mc = marketCond(market, p); if (mc) conds.push(mc)
  const rows = (await store.pool.query(`SELECT text, ts, chat_name, chat_jid, from_me, is_group FROM messages WHERE ${conds.join(' AND ')}`, p)).rows
  return requestView(rows, generatedAt)
}

module.exports = { REQUEST_DAYS, LOOKBACK_DAYS, closeId, isClose, isGenuine, requestView, openRequests }

// Self-check: node src/requests.js
if (require.main === module) {
  const assert = require('assert')
  for (const t of ['WS/DSO/26-27/14219 done', 'ws / dso / 26-27 / 14219', 'FC/SI26-27/22400', 'PO/A12/7']) assert(isClose(t), t)
  for (const t of ['delivery 12/08/2026', 'see https://x.com/a/b1/c2', 'red/blue/green', 'WS/14219', '']) assert(!isClose(t), t)
  for (const t of ['Rate?', 'need 20 m Velvet 07', 'order punch nahi ho raha', 'स्टॉक है?']) assert(isGenuine(t), t)
  for (const t of ['hi', 'Good morning sir 🙏', 'ok thanks 👍', 'Noted.', '[sticker]', '[reaction 👍]', '?', '']) assert(!isGenuine(t), t)
  const D = Date.parse('2026-08-02T19:00:00+05:30'), at = (h) => D - h * 3600e3
  const m = (chat_name, h, from_me, text) => ({ chat_name, is_group: 1, from_me, text, ts: at(h) })
  const v = requestView([
    m('A', 80, 0, 'need 40 m'), m('A', 50, 0, 'update?'), // open 3 days, 2 asks
    m('B', 60, 0, 'rate pls'), m('B', 40, 1, 'DS/DSO/26-27/1'), // closed before today
    m('C', 10, 0, 'send books'), m('C', 5, 1, 'WS/DSO/26-27/2'), m('C', 5, 1, 'WS/DSO/26-27/2'), // closed today (dup row)
    m('D', 3, 0, 'hello'), m('D', 2, 1, 'WS/DSO/26-27/3'), // greeting only: never a request
    m('E', 4, 1, 'we sent the list'), // team only
    { chat_name: 'F', is_group: 0, from_me: 0, text: 'need price', ts: at(1) }, // direct chat
    m('H', 6, 1, 'WS/DSO/26-27/9'), m('H', 5, 1, 'WS/DSO/26-27/10'), // older request closed today: counts once
    m('G', 30, 0, 'need 5 m'), m('G', 8, 1, 'ND/DSO/26-27/4'), m('G', 1, 0, 'one more roll pls'), // closed today, then open again
    m('I', 240, 0, 'samples pending'), // 10 days, still open: overdue, not a new request
    m('J', 170, 0, 'need 3 rolls'), m('J', 3, 1, 'ws / dso / 26-27 / 77'), // 7-day-old request closed today: older
    m('K', 400, 0, 'very old ask'), // over 15 days: dropped
  ], D)
  // new requests in 4 days: A, B, C, G. Closed today: C, G recent; D, H, J older
  assert.deepStrictEqual([v.requested, v.closedToday.length, v.closedTodayRecent, v.closedTodayOlder, v.overdue], [4, 5, 2, 3, 1])
  assert.deepStrictEqual(v.open.map((x) => [x.customer, x.ageDays, x.asks, x.overdue]), [['I', 10, 1, true], ['A', 3, 2, false], ['G', 0, 1, false]])
  assert.deepStrictEqual(v.closedToday.find((x) => x.customer === 'J').id, 'WS/DSO/26-27/77')
  assert.strictEqual(v.closedToday.find((x) => x.customer === 'H').more, 1)
  console.log('requests self-check ok')
}
