// =============================================================
//  Sonar — sales regions, read from the group name's prefix.
//    AP1 …  → Krishna (Andhra Pradesh, part 1)
//    AP2 …  → Vizag   (Andhra Pradesh, part 2)
//    AP  …  → Other Andhra (AP groups not tagged 1 or 2)
//    RY  …  → Rayalaseema
//    TG  …  → Telangana
//    anything else → Hyderabad
//  Prefix matching is forgiving: "AP1", "AP 1", "AP-1", "AP1Darpan", "TG." all work.
// =============================================================

// Display order in reports. Colours are region identity only (status keeps red/amber/green).
const REGIONS = [
  { key: 'hyd', label: 'Hyderabad', short: 'Hyderabad', color: '#0f7a84' },
  { key: 'tg', label: 'Telangana', short: 'Telangana', color: '#2563a6' },
  { key: 'ap1', label: 'AP1 · Krishna', short: 'AP1 Krishna', color: '#6a4c9c' },
  { key: 'ap2', label: 'AP2 · Vizag', short: 'AP2 Vizag', color: '#a23b72' },
  { key: 'ap', label: 'AP · Other Andhra', short: 'AP Other', color: '#8a5a2b' },
  { key: 'ry', label: 'Rayalaseema', short: 'Rayalaseema', color: '#5f6b1f' },
]
const LABEL = Object.fromEntries(REGIONS.map((r) => [r.key, r.label]))
const ORDER = Object.fromEntries(REGIONS.map((r, i) => [r.key, i]))

function regionOf(name) {
  const s = String(name || '').trim().replace(/^\(old\)\s*/i, '')
  if (/^AP\s*-?\s*1(?!\d)/i.test(s)) return 'ap1'
  if (/^AP\s*-?\s*2(?!\d)/i.test(s)) return 'ap2'
  if (/^AP\b/i.test(s)) return 'ap'
  if (/^RY\b/i.test(s)) return 'ry'
  if (/^TG\b/i.test(s)) return 'tg'
  return 'hyd' // strictly by prefix: everything else is Hyderabad
}
const regionLabel = (key) => LABEL[key] || LABEL.hyd
const regionOrder = (key) => ORDER[key] ?? 99
const regionColor = (key) => (REGIONS[ORDER[key]] || REGIONS[0]).color

// Everything the report needs for regions, in one place (shared by the live report and the sample).
//   groups: [{ group, msgs, is_group?, customer?, ... }]  escalations/opportunities: [{ account, ... }]
//   customer: the customer posted in the window (default: any group with messages). A group is one customer.
//   aiRegions: [{ region, summary }]  regionFor: name -> region key (default: from the name prefix)
function regionView({ groups = [], escalations = [], opportunities = [], lost = [], aiRegions = [], ai = false, regionFor = regionOf } = {}) {
  const norm = (x) => String(x || '').trim().toLowerCase()
  const outGroups = groups.map((g) => {
    if (g.is_group === false) return { ...g, customer: false, region: 'direct', regionLabel: 'Direct chats', regionColor: '#8a939c' } // no region
    const k = regionFor(g.group)
    const customer = g.customer === undefined ? g.msgs > 0 : !!g.customer
    return { ...g, customer, region: k, regionLabel: regionLabel(k), regionColor: regionColor(k) }
  }).sort((x, y) => regionOrder(x.region) - regionOrder(y.region) || y.msgs - x.msgs)
  const tag = (rows) => (rows || []).map((r) => { const k = regionFor(r.account ?? r.customer); return { ...r, region: k, regionLabel: regionLabel(k), regionColor: regionColor(k) } })
  const esc = tag(escalations), opp = tag(opportunities)
  // Escalation/opportunity counts are distinct accounts, like the category counts.
  const accounts = (rows, key) => new Set(rows.filter((r) => r.region === key).map((r) => norm(r.account))).size
  const summaries = new Map((aiRegions || []).map((r) => [r.region, r.summary]))
  const regions = REGIONS.map((r) => {
    const gs = outGroups.filter((g) => g.region === r.key)
    return {
      key: r.key, label: r.label, short: r.short, color: r.color, groups: gs.length, customers: gs.filter((g) => g.customer).length, msgs: gs.reduce((n, g) => n + g.msgs, 0),
      escalations: ai ? accounts(esc, r.key) : null,
      opportunities: ai ? accounts(opp, r.key) : null,
      summary: summaries.get(r.key) || '',
    }
  }).filter((r) => r.groups)
  return { groups: outGroups, regions, customers: outGroups.filter((g) => g.customer).length, escalations: esc, opportunities: opp, lost: tag(lost) }
}

// One paragraph the AI reads so its analysis can speak in regions.
const PROMPT_NOTE = `REGIONS: every group belongs to one sales region, taken from the group-name prefix: "AP1" = Krishna (Andhra Pradesh part 1), "AP2" = Vizag (Andhra Pradesh part 2), any other "AP" group = Other Andhra (Andhra Pradesh, not Krishna or Vizag), "RY" = Rayalaseema, "TG" = Telangana; every other group is Hyderabad. Always write the region names exactly as: Hyderabad, Telangana, AP1 · Krishna, AP2 · Vizag, AP · Other Andhra, Rayalaseema. The region of each group is given in the GROUP ACTIVITY table and in each transcript heading. Use these region names when a problem or opportunity is concentrated in one region.`

// Two markets, each with its own report, schedule and email list.
//   hyd   = Hyderabad groups (no region prefix)
//   other = every other region (TG, AP1, AP2, AP, RY)
// Groups only: a market report never includes one-to-one chats.
const MARKETS = { hyd: 'Hyderabad', other: 'AP & Telangana' }
const marketKey = (v) => (Object.prototype.hasOwnProperty.call(MARKETS, v) ? v : null)
// Postgres twin of regionOf for "not Hyderabad" (Postgres writes \b as \y). The self-check keeps them in step.
const NON_HYD_SQL = String.raw`^\s*(\(old\)\s*)?(AP\s*-?\s*[12]([^0-9]|$)|AP\y|RY\y|TG\y)`
const NON_HYD_RX = new RegExp(NON_HYD_SQL.replace(/\\y/g, '\\b'), 'i')
// SQL condition (and its parameter, pushed onto p) keeping one market's group messages; null = no filter.
function marketCond(market, p) {
  if (!marketKey(market)) return null
  p.push(NON_HYD_SQL)
  return `is_group = 1 AND COALESCE(NULLIF(chat_name, ''), chat_jid) ${market === 'hyd' ? '!~*' : '~*'} $${p.length}`
}

module.exports = { REGIONS, regionOf, regionLabel, regionOrder, regionColor, regionView, PROMPT_NOTE, MARKETS, marketKey, marketCond, NON_HYD_SQL }

// Self-check: node src/regions.js
if (require.main === module) {
  const assert = require('assert')
  const names = ['AP1 Darpan', 'AP 1 Kejals', 'ap-2 Sham Emp', 'AP2Vizag', 'AP12 Odd', 'AP Laxmi', 'APEX Decor', 'RY Ganpati', 'Ryan Home', 'TG Kapaas', 'TGX', 'tg. deep', '(old) AP1 Colors', '  TG Ashoka', 'Caliber Group', 'Decor India, Noida', '120363012345@g.us', 'AP_x']
  for (const n of names) assert.strictEqual(NON_HYD_RX.test(n), regionOf(n) !== 'hyd', n)
  const p = []
  assert.strictEqual(marketCond('hyd', p), "is_group = 1 AND COALESCE(NULLIF(chat_name, ''), chat_jid) !~* $1")
  assert.strictEqual(marketCond('x', p), null)
  console.log('regions self-check ok')
}
