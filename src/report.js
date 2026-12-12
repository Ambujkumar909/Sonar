// =============================================================
//  Sonar — "Customer Chat Review" report builder (v2).
//  Pulls authoritative counts from Postgres, asks Claude for the categorized
//  analysis (escalations + opportunities), merges, and renders via
//  src/reportTemplate.js. Used by /api/report (metrics) and /api/reports (AI).
// =============================================================
const store = require('./store')
const aiReport = require('./aiReport')
const { renderReport } = require('./reportTemplate')
const { regionView } = require('./regions')
const orders = require('./orders')
const requests = require('./requests')
const { MARKETS, marketCond } = require('./regions')

const IN = (opts) => (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', ...opts }) : '—')
const fmtDateTime = IN({ day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const fmtDayRaw = IN({ day: '2-digit', month: 'short', year: 'numeric' })
const fmtDay = (ms) => fmtDayRaw(ms).replace(/ /g, '-')
const norm = (s) => String(s || '').trim().toLowerCase()

async function generateReport({ ids, days = null, ai = false, generatedAt = Date.now(), market } = {}) {
  const scoped = Array.isArray(ids)
  const genOn = fmtDateTime(generatedAt)
  const daysLabel = days ? `${days}-Day Snapshot` : 'Full History'
  const msgWindow = days ? `${days}d` : 'all'
  const marketLabel = MARKETS[market] || ''
  const title = `Customer Chat Review${marketLabel ? ': ' + marketLabel : ''} (${daysLabel})`
  const footerBase = (win) => `Generated from Sonar-captured WhatsApp chats (${win}). Escalations grouped in 4 categories; Opportunities in 5 (Bulk/Project · Deal-at-close · New-collection · Onboarding · Convert & save). Opportunity signals are inferential — an enquiry is not a booked order; validate & value against SAP/ERP. Quotes verbatim (Hindi translated). Counts are customers affected (each WhatsApp group is one customer). Unique customers handled = WhatsApp groups where the customer posted at least once in this window; each group counts once, however many messages it sent. Confidential — internal management use only.`

  if (scoped && ids.length === 0) {
    return { html: renderReport({ title, subtitle: 'Sonar WhatsApp capture', tagLine: 'No sessions granted', kpis: [], groups: [], ai: false, footerNote: footerBase('—') }), stats: { messages: 0, chats: 0 }, summary: { title, windowShort: daysLabel, marketLabel, verdict: '', kpis: [] } }
  }

  const q = (sql, params) => store.pool.query(sql, params)
  const conds = [], p = []
  if (scoped) { p.push(ids); conds.push(`session_id = ANY($${p.length})`) }
  if (days) { p.push(generatedAt - days * 86400000); conds.push(`ts >= $${p.length}`) }
  const mc = marketCond(market, p); if (mc) conds.push(mc)
  const filt = conds.length ? ' WHERE ' + conds.join(' AND ') : ''

  const t = (await q(`SELECT COUNT(*)::int n, COUNT(DISTINCT (session_id, chat_jid))::int chats, MIN(ts) mn, MAX(ts) mx FROM messages${filt}`, p)).rows[0] || {}
  const totalMsgs = t.n || 0
  const windowShort = totalMsgs ? `${fmtDay(t.mn)} → ${fmtDay(t.mx)}` : daysLabel

  if (totalMsgs === 0) {
    return {
      html: renderReport({ title, subtitle: `Source: Sonar WhatsApp capture · generated ${genOn}`, tagLine: `Window: ${daysLabel} · no messages captured yet`,
        kpis: [{ value: '0', label: 'Unique customers handled' }, { value: '0', label: 'Messages' }, { value: '0', label: 'Orders processed', cls: 'green' }], groups: [], ai: false, footerNote: footerBase(daysLabel) }),
      stats: { messages: 0, chats: 0 },
      summary: { title, windowShort: daysLabel, marketLabel, verdict: '', kpis: [] },
    }
  }

  // cust = messages from the customer side (not our team). A group is one customer.
  const ga = (await q(`SELECT COALESCE(NULLIF(chat_name, ''), chat_jid) name, COUNT(*)::int msgs, SUM(CASE WHEN from_me = 0 THEN 1 ELSE 0 END)::int cust, MAX(is_group)::int is_group FROM messages${filt} GROUP BY 1 ORDER BY msgs DESC`, p)).rows
  const groupActivity = ga.map((r) => ({ name: r.name, msgs: r.msgs, is_group: !!r.is_group, customer: !!r.is_group && r.cust > 0 }))
  // Unique customers handled: each group counted once if the customer posted in the window.
  const customers = groupActivity.filter((g) => g.customer).length

  // Processed orders: order numbers posted in chat (see src/orders.js), not AI.
  const ov = orders.orderView(await orders.processedOrders({ ids, days, generatedAt, market }))
  // Open requests (src/requests.js): own 4-day / 15-day windows, whatever this report's window.
  const rq = await requests.openRequests({ ids, generatedAt, market })

  const baseKpis = [
    { value: customers.toLocaleString('en-IN'), label: 'Unique customers handled' },
    { value: '~' + totalMsgs.toLocaleString('en-IN'), label: `Messages (${msgWindow})` },
    { value: ov.total.toLocaleString('en-IN'), label: 'Orders processed', cls: 'green' },
    { value: rq.open.length.toLocaleString('en-IN'), label: 'Open requests (customers waiting)', cls: 'amber' },
  ]

  let aidata = null
  if (ai) {
    const r = await aiReport.analyze({ ids, days, generatedAt, market, groupActivity: groupActivity.map((g) => ({ name: g.name, msgs: g.msgs })) })
    aidata = r.data
  }
  const aiOk = !!aidata

  const aiByName = new Map((aidata?.groups || []).map((g) => [norm(g.group), g]))
  const rv = regionView({
    groups: groupActivity.map((g) => {
      const a = aiByName.get(norm(g.name))
      return { group: g.name, msgs: g.msgs, is_group: g.is_group, customer: g.customer, statusCls: a?.status_class, statusLabel: a?.status_label, concern: a?.concern }
    }),
    escalations: aidata?.escalations, opportunities: aidata?.opportunities, lost: aidata?.lost_business, aiRegions: aidata?.regions, ai: aiOk,
  })
  const groups = rv.groups

  const data = {
    title,
    subtitle: `Source: WhatsApp capture · ${customers} customer${customers !== 1 ? 's' : ''} handled · generated ${genOn}`,
    tagLine: `Window: ${windowShort}  |  ${customers} customers handled  |  ~${totalMsgs.toLocaleString('en-IN')} messages  |  ${ov.total.toLocaleString('en-IN')} orders processed`,
    windowShort,
    kpis: baseKpis,
    groups,
    regions: rv.regions,
    orders: ov,
    requests: rq,
    ai: aiOk,
    footerNote: footerBase(windowShort),
  }

  if (aiOk) {
    data.banner = aidata.banner
    const lostN = new Set(rv.lost.filter((x) => x.status === 'lost').map((x) => norm(x.customer))).size
    data.kpis = [...baseKpis, ...(rv.lost.length ? [{ value: String(lostN), label: 'Customers lost', cls: 'red' }] : []), ...(aidata.kpis || []).map((k) => ({ value: k.value, label: k.label, cls: k.tone }))]
    data.lost = { rows: rv.lost, reasons: aidata.lost_reasons || [], headline: aidata.lost_headline || '' }
    data.escalations = rv.escalations
    data.escalationCounts = aidata.escalation_counts
    data.opportunities = rv.opportunities
    data.opportunityCounts = aidata.opportunity_counts
    data.actionsFix = aidata.actions_fix
    data.actionsWin = aidata.actions_win
    data.actionsStructural = aidata.actions_structural
  }

  const summary = {
    title, windowShort, marketLabel,
    verdict: aiOk ? (aidata.banner || []).map((b) => b.text).join(' ').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*]+)\*/g, '$1') : '',
    kpis: data.kpis,
  }
  return { html: renderReport(data), stats: { messages: totalMsgs, chats: t.chats || 0 }, summary }
}

module.exports = { generateReport }
