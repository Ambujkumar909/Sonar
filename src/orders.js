// =============================================================
//  Sonar — processed orders, read from the order numbers posted in chat.
//  A processed order is posted as  <SERIES>/DSO/<FY>/<NUMBER>, e.g.
//    "WS/DSO/26-27/14219 done"   "ND/DSO/26-27/5171"
//  ("done" is optional). Rules, no AI, so the count is exact:
//    - spacing/case are forgiven: "ws / dso / 26-27 / 14219" matches
//    - several numbers in one message each count
//    - an order counts once, at the time it was FIRST posted (reposts and
//      quoted replies never double-count; quoted text is not read at all)
//    - other document numbers (e.g. invoice "FC/SI26-27/22400") never match
// =============================================================
const store = require('./store')
const { marketCond } = require('./regions')

const ORDER_RX = /(?<![A-Za-z])([A-Za-z]{1,5})\s*\/\s*DSO\s*\/\s*(\d{2})\s*-\s*(\d{2})\s*\/\s*(\d{1,8})(?!\d)/gi

// Every order number in one message, normalised ("WS/DSO/26-27/14219").
function findOrderIds(text) {
  const out = []
  for (const m of String(text || '').matchAll(ORDER_RX)) {
    const id = `${m[1].toUpperCase()}/DSO/${m[2]}-${m[3]}/${Number(m[4])}`
    if (!out.includes(id)) out.push(id)
  }
  return out
}

// rows: [{ text, ts, chat_name, chat_jid, sender_name }] in any order -> one entry per order, first sighting wins.
function dedupeOrders(rows) {
  const first = new Map()
  for (const r of [...rows].sort((a, b) => Number(a.ts) - Number(b.ts))) {
    for (const id of findOrderIds(r.text)) {
      if (first.has(id)) continue
      first.set(id, { id, series: id.split('/')[0], ts: Number(r.ts), account: r.chat_name || String(r.chat_jid || '').split('@')[0], postedBy: r.from_me ? 'Team (this phone)' : (r.sender_name || '') })
    }
  }
  return [...first.values()]
}

// Orders first posted inside the window. Older history is read too, so an order posted
// before the window and repeated inside it is not counted as new.
async function processedOrders({ ids, days = null, generatedAt = Date.now(), market } = {}) {
  if (Array.isArray(ids) && ids.length === 0) return []
  const p = [], conds = [`text ~* 'DSO'`]
  if (Array.isArray(ids)) { p.push(ids); conds.push(`session_id = ANY($${p.length})`) }
  const mc = marketCond(market, p); if (mc) conds.push(mc)
  const rows = (await store.pool.query(`SELECT text, ts, chat_name, chat_jid, sender_name, from_me FROM messages WHERE ${conds.join(' AND ')}`, p)).rows
  const since = days ? generatedAt - days * 86400000 : -Infinity
  return dedupeOrders(rows).filter((o) => o.ts >= since && o.ts <= generatedAt)
}

const IST_DAY = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) // YYYY-MM-DD
const istParts = (ms, opts) => new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', ...opts })

// Everything the report shows about orders, newest first.
function orderView(orders = []) {
  const list = [...orders].sort((a, b) => b.ts - a.ts).map((o) => ({
    ...o,
    day: IST_DAY(o.ts),
    dayLabel: istParts(o.ts, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }),
    time: istParts(o.ts, { hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase(),
    hour: Number(istParts(o.ts, { hour: '2-digit', hour12: false })) % 24,
  }))
  const count = (key) => {
    const m = new Map()
    for (const o of list) m.set(o[key], (m.get(o[key]) || 0) + 1)
    return m
  }
  // every calendar day from first to last order, so quiet days show as gaps
  const perDay = count('day'), byDay = []
  if (list.length) {
    const last = list[0].day
    for (let d = new Date(list[list.length - 1].day + 'T12:00:00Z'); ; d.setUTCDate(d.getUTCDate() + 1)) {
      const key = d.toISOString().slice(0, 10)
      byDay.push({ day: key, n: perDay.get(key) || 0, label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' }), dow: d.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' }) })
      if (key >= last || byDay.length > 400) break
    }
  }
  const busiest = byDay.reduce((b, d) => (d.n > (b?.n || 0) ? d : b), null)
  const topAccounts = [...count('account')].map(([account, n]) => ({ account, n })).sort((a, b) => b.n - a.n || a.account.localeCompare(b.account))
  const series = [...count('series')].map(([code, n]) => ({ code, n })).sort((a, b) => b.n - a.n || a.code.localeCompare(b.code))
  // time of day the orders were processed, in 2-hour slots (IST)
  const SLOTS = [[0, 10, 'Before 10 AM'], [10, 12, '10 AM – 12 PM'], [12, 14, '12 – 2 PM'], [14, 16, '2 – 4 PM'], [16, 18, '4 – 6 PM'], [18, 20, '6 – 8 PM'], [20, 24, 'After 8 PM']]
  const byHour = SLOTS.map(([a, b, label]) => ({ label, n: list.filter((o) => o.hour >= a && o.hour < b).length }))
  const peak = byHour.reduce((b, h) => (h.n > (b?.n || 0) ? h : b), null)
  const repeat = topAccounts.filter((a) => a.n > 1)
  const activeDays = byDay.filter((d) => d.n).length
  return {
    total: list.length, accounts: topAccounts.length, list, byDay, busiest, topAccounts, series, byHour, peak,
    repeatAccounts: repeat.length, repeatOrders: repeat.reduce((n, a) => n + a.n, 0),
    perDay: activeDays ? Math.round((list.length / activeDays) * 10) / 10 : 0, activeDays,
    first: list.length ? list[list.length - 1].ts : null, last: list.length ? list[0].ts : null,
  }
}

module.exports = { ORDER_RX, findOrderIds, dedupeOrders, processedOrders, orderView }
