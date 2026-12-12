// =============================================================
//  Sonar — fully-populated SAMPLE report (v2 categorized format).
//  Used only to test email delivery + formatting. Fixed demo data,
//  never touches the database. Mirrors customer-chat-review-2026-08-02.html.
// =============================================================
const { renderReport } = require('./reportTemplate')
const { regionView } = require('./regions')
const { orderView } = require('./orders')
const { requestView } = require('./requests')

// Demo chat lines for Open Requests (20 Jul – 02 Aug 2026 IST), run through the real rules.
const SAMPLE_NOW = Date.parse('2026-08-02T19:00:00+05:30')
const SAMPLE_REQUESTS = requestView([ // [customer, "MM-DD HH:MM" IST, from_me, text]
  ['Shreenathji', '07-23 12:10', 0, 'Need 6 books of Verona for the showroom, when can you send?'],
  ['Shreenathji', '07-27 10:00', 0, 'Reminder: Verona books still not received'],
  ['Sham Emp', '07-26 15:30', 0, 'STILL WAITING for the 10-Jul dispatch, please share LR copy'],
  ['Decor India, Noida', '07-27 11:00', 0, 'Need 128 m of Linen Legacy for a project, hold stock please'],
  ['Caliber Group', '07-29 11:20', 0, 'Need 40 m Velvetlike 07 for a hotel project, please confirm stock'],
  ['Caliber Group', '07-30 16:05', 0, 'Any update on the 40 m?'],
  ['Kejals', '07-30 10:12', 0, 'Good morning sir 🙏'],
  ['Kejals', '07-30 12:40', 0, 'Rate for Silky Satin 21 and 24? Customer waiting'],
  ['Kejals', '07-31 15:02', 1, 'DS/DSO/26-27/5171 done'],
  ['Odds and Ends', '07-31 09:30', 0, 'Order of 10-Jul still not dispatched, STILL WAITING'],
  ['Sham Emp', '08-01 11:48', 0, 'Pls share dispatch date for last PO'],
  ['Sham Emp', '08-01 12:02', 1, 'Will check and revert'],
  ['Colors', '07-31 17:20', 0, 'Rate for Velvetlike 07 and 12 please'],
  ['KVT Furnishings', '08-01 10:02', 0, 'Web shows Aug, portal shows 15-Sept for Wigan. Which is right?'],
  ['KVT Furnishings', '08-02 11:05', 1, 'WS/DSO/26-27/14301'],
  ['Mansaram', '08-02 09:15', 0, 'Send 2 books of new Linen Legacy collection'],
  ['Mansaram', '08-02 11:46', 1, 'ws / dso / 26-27 / 14296 done'],
  ['Ganpati Exc', '08-02 10:40', 0, 'Discount approval on 96 m? Will confirm order today'],
  ['Ganpati Exc', '08-02 18:10', 1, 'ND/DSO/26-27/5240'],
  ['Ashoka Foam', '08-02 12:30', 0, 'order punch nahi ho raha, QR se price nahi aa rahi'],
  ['Ashoka Foam', '08-02 12:31', 0, 'please check urgent'],
  ['HomeStore / Orchid', '08-02 14:15', 0, 'Need price list + samples for the 6 new books'],
  ['Drapes & Spreads', '08-02 13:00', 0, 'ok thanks 👍'],
  ['Colors', '08-02 15:40', 0, '[sticker]'],
  ['Decor India, Noida', '08-02 10:20', 1, 'WS/DSO/26-27/14288 done'], // asked 6 days ago: older
  ['Decor India, Noida', '08-02 16:37', 1, 'WS/DSO/26-27/14310'],
  ['Kapaas', '08-02 14:12', 1, 'WS/DSO/26-27/14299'],
].map(([chat_name, t, from_me, text]) => ({ chat_name, is_group: 1, from_me, text, ts: Date.parse(`2026-${t.replace(' ', 'T')}:00+05:30`) })), SAMPLE_NOW)

// Demo processed orders (fixed, 31 Jul – 02 Aug 2026 IST). Live reports read them from
// order numbers posted in chat, e.g. "WS/DSO/26-27/14219 done".
const SAMPLE_ORDERS = (() => {
  const plan = [ // [day, "HH:MM" IST, account, series]
    ['2026-07-31', '10:42', 'Decor India, Noida', 'WS'], ['2026-07-31', '11:15', 'Mansaram', 'WS'], ['2026-07-31', '12:08', 'Laxmi Decor (101272)', 'DS'],
    ['2026-07-31', '12:51', 'Caliber Group', 'WS'], ['2026-07-31', '14:20', 'Haryana HL (backhand)', 'ND'], ['2026-07-31', '15:02', 'Kejals', 'DS'],
    ['2026-07-31', '16:37', 'Decor India, Noida', 'WS'], ['2026-07-31', '18:10', 'Ganpati Exc', 'ND'],
    ['2026-08-01', '09:48', 'N.P. Parekh Inc (Mumbai)', 'ND'], ['2026-08-01', '10:31', 'Drapes & Spreads', 'DS'], ['2026-08-01', '11:05', 'KVT Furnishings', 'WS'],
    ['2026-08-01', '11:46', 'Mansaram', 'WS'], ['2026-08-01', '12:22', 'Colors', 'DS'], ['2026-08-01', '12:58', 'Ashoka Foam', 'WS'],
    ['2026-08-01', '13:34', 'Drapes & Spreads', 'DS'], ['2026-08-01', '14:12', 'Kapaas', 'WS'], ['2026-08-01', '14:49', 'Odds and Ends', 'ND'],
    ['2026-08-01', '15:27', 'Decor India, Noida', 'WS'], ['2026-08-01', '16:03', 'MO Designs', 'DS'], ['2026-08-01', '17:18', 'HomeStore / Orchid', 'WS'],
    ['2026-08-01', '19:40', 'Laxmi Decor (101272)', 'DS'],
    ['2026-08-02', '10:09', 'Caliber Group', 'WS'], ['2026-08-02', '10:55', 'Kejals', 'DS'], ['2026-08-02', '11:38', 'ELEMENTTO', 'ND'],
    ['2026-08-02', '12:14', 'Drapes & Spreads', 'DS'], ['2026-08-02', '13:02', 'Mansaram', 'WS'], ['2026-08-02', '14:26', 'Haryana HL (backhand)', 'ND'],
    ['2026-08-02', '15:44', 'Ganpati Exc', 'ND'],
  ]
  const next = { WS: 14219, DS: 4104, ND: 5160 }, desk = { WS: 'Wholesale desk', DS: 'Distributor desk', ND: 'Distributor desk' }
  return plan.map(([day, t, account, series]) => ({
    id: `${series}/DSO/26-27/${next[series]++}`, series, account, postedBy: desk[series],
    ts: Date.parse(`${day}T${t}:00+05:30`),
  }))
})()

// Demo region for each sample group (live reports read it from the group-name prefix).
// Spread across all six regions so every part of the region layout shows.
const SAMPLE_REGION = {
  'caliber group': 'hyd', 'decor india, noida': 'hyd', 'kvt furnishings': 'hyd', 'nirmals': 'hyd', 'skd': 'hyd', 'mansaram': 'hyd', 'homestore / orchid': 'hyd',
  'deep curtains': 'tg', 'ashoka foam': 'tg', 'kapaas': 'tg', 'others (instyle, gallery one, shreenathji, ambey, bombay canvas, kf-home, gagan…)': 'tg',
  'golden drape vaishali (102128)': 'ap1', 'drapes & spreads': 'ap1', 'colors': 'ap1', 'kejals': 'ap1',
  'sham emp': 'ap2', 'odds and ends': 'ap2', 'mo designs': 'ap2', 'elementto': 'ap2',
  'laxmi decor (101272)': 'ap', 'haryana hl (backhand)': 'ap',
  'ganpati exc': 'ry', 'n.p. parekh inc (mumbai)': 'ry',
}
// Group name, or an account line like "Deep Curtains / Caliber" -> region of its first named group.
function sampleRegion(name) {
  const n = String(name || '').trim().toLowerCase()
  if (SAMPLE_REGION[n]) return SAMPLE_REGION[n]
  const first = n.split(/\s*[/,(]\s*/)[0]
  const key = Object.keys(SAMPLE_REGION).find((k) => first && (k.startsWith(first) || first.startsWith(k.split(/[ ,(]/)[0])))
  return key ? SAMPLE_REGION[key] : 'hyd'
}
const SAMPLE_REGION_READ = [
  { region: 'hyd', summary: '**Portal / QR outage** hit Caliber and SKD; Decor India 128 m project and KVT discount waiting to close.' },
  { region: 'tg', summary: '**Deep Curtains cancelled** main + sheet on no-stock; Ashoka Foam could not punch orders.' },
  { region: 'ap1', summary: '**Discontinued SKUs** (Colors, Wigan) — offer alternatives; Drapes & Spreads saved by substitution.' },
  { region: 'ap2', summary: '**Dispatch delays** at Sham Emp ("STILL WAITING") and Odds and Ends; MO Designs 300 m pipeline.' },
  { region: 'ap', summary: '**Onboarding** — Haryana HL mapped and placed a first PO; Laxmi Decor stock queries serviced.' },
  { region: 'ry', summary: '**Ganpati 82 + 54 m project** waiting on a 5% discount nod.' },
]

const groups = [
  { group: 'Caliber Group', msgs: 55, statusCls: 'p-red', statusLabel: 'Portal + stock', concern: '"Unable to punch, portal not working"; 100–110 m stock checks; unconfirmed "available" order (2 days old)' },
  { group: 'Decor India, Noida', msgs: 46, statusCls: 'p-green', statusLabel: 'Project order', concern: '128 m Natural Jacquard project (confirm/dispatch); ship-to-Panipat blocked → re-route; app not showing' },
  { group: 'KVT Furnishings', msgs: 41, statusCls: 'p-amber', statusLabel: 'Stock ETA + deal', concern: 'ETA 15-Sept vs website Aug; "customer waiting"; discount-to-close pending' },
  { group: 'Deep Curtains', msgs: 35, statusCls: 'p-red', statusLabel: 'Cancellation', concern: 'Soph Jacquard & Cocoon no-stock → cancelled main+sheet; Maharaja 62 m+61 m to close' },
  { group: 'Nirmals', msgs: 33, statusCls: 'p-amber', statusLabel: 'Discontinued + dispatch', concern: 'Supervio discontinued; Neutral AID not dispatched; many stock enquiries serviced' },
  { group: 'Golden Drape Vaishali (102128)', msgs: 26, statusCls: 'p-amber', statusLabel: 'No-stock + mapping', concern: '100 m urgent "no stock exp 10-Aug"; "book map nahi, QR se price nahi"' },
  { group: 'SKD', msgs: 22, statusCls: 'p-amber', statusLabel: 'Portal + same-lot', concern: '"Server error / portal not working"; self-pickup Noida; need same-lot as invoice' },
  { group: 'Ashoka Foam', msgs: 21, statusCls: 'p-amber', statusLabel: 'Punch failure', concern: '"Order punch nahi ho raha"; rates ask; Treillis II punched & dispatched' },
  { group: 'Drapes & Spreads', msgs: 19, statusCls: 'p-green', statusLabel: 'Substitution save', concern: '"App not working"; Silky Satin no-stock → Luscious Satin 2 (saved); POs punched' },
  { group: 'Sham Emp', msgs: 19, statusCls: 'p-red', statusLabel: 'Dispatch delay', concern: 'Delicate Sheers 164 m by-air; "STILL WAITING"; mill confirmation pending' },
  { group: 'Odds and Ends', msgs: 18, statusCls: 'p-red', statusLabel: 'Urgent + ageing', concern: 'PO-531560 urgent Tarapur; Order 523483 (10-Jul) ageing' },
  { group: 'Laxmi Decor (101272)', msgs: 17, statusCls: 'p-amber', statusLabel: 'Discontinued', concern: 'Stock enquiries serviced; "Discontinued Sku"; PO-532008 punched' },
  { group: 'Mansaram', msgs: 16, statusCls: 'p-green', statusLabel: 'Serviced', concern: 'Stock checks → PO-531714; Blue Sky IV only 3+1 m' },
  { group: 'Colors', msgs: 15, statusCls: 'p-amber', statusLabel: 'Discontinued', concern: 'Wigan discontinued ("from dealers?"); Lush Chenille/Naturama punched' },
  { group: 'Haryana HL (backhand)', msgs: 15, statusCls: 'p-green', statusLabel: 'Onboarding', concern: '"Please map this catalogue" → mapped → PO-531921; stock checks' },
  { group: 'Kapaas', msgs: 12, statusCls: 'p-amber', statusLabel: 'Stock + urgent', concern: 'Signature Velvet 3007 not in stock; Platina urgent by-air; POs punched' },
  { group: 'N.P. Parekh Inc (Mumbai)', msgs: 12, statusCls: 'p-amber', statusLabel: 'Portal error', concern: 'Classic Sheers-47 query; "ERROR IN PORTAL" → CC punched PO-531779' },
  { group: 'MO Designs', msgs: 11, statusCls: 'p-green', statusLabel: 'Pipeline 300 m', concern: 'Linen Legacy 300 m (2-3 wks); Challis enquiries answered' },
  { group: 'Kejals', msgs: 11, statusCls: 'p-amber', statusLabel: 'System', concern: '"Online system not updated"; price/roll-rate; PO-531856' },
  { group: 'Ganpati Exc', msgs: 10, statusCls: 'p-green', statusLabel: 'Project + return', concern: 'Bible of Texture 82+54 m (project, 5% discount pending); goods-return debit note → CN' },
  { group: 'ELEMENTTO', msgs: 11, statusCls: 'p-green', statusLabel: 'New range + ledger', concern: 'Blackout Curtains III hanger AV (new range); ledger reconciliation ask' },
  { group: 'HomeStore / Orchid', msgs: 6, statusCls: 'p-green', statusLabel: 'New books', concern: 'Price-list + HSN for 6 new collections; Linen Essence order confirmed' },
  { group: 'Others (Instyle, Gallery One, Shreenathji, Ambey, Bombay Canvas, KF-Home, Gagan…)', msgs: 8, statusCls: 'p-grey', statusLabel: 'Low / mixed', concern: 'New user-id & first POs, mapping, price/RRP, single orders, dispatch pushes' },
]

const escalations = [
  { category: 'stock', severity: 'High', account: 'KVT Furnishings', issue: 'New stock ETA slipped to **15-Sept** (website showed August); "customer is waiting" — dispatched available, balance ASAP' },
  { category: 'stock', severity: 'High', account: 'Deep Curtains', issue: 'Sophisticated Jacquard 44 (no stock, 4-5 wks) & Cocoon 24 (3-4 wks) → customer **cancelled main + sheet + Metallic Muse**' },
  { category: 'stock', severity: 'Med', account: 'Colors', issue: 'Wigan Sr.22 (~25 m) — "Material discontinued"; "any possibility to get from dealers?"' },
  { category: 'stock', severity: 'Med', account: 'Nirmals', issue: 'Supervio-15 "Material discontinued, please change"; Neutral AID-15 pending' },
  { category: 'stock', severity: 'Med', account: 'Caliber / Laxmi / Golden Drape / Softzone', issue: '"No stock by 24-Aug"; Verona sr.13 discontinued; Laxmi "Discontinued Sku"; Softzone Velvetlike discontinued' },
  { category: 'dispatch', severity: 'High', account: 'Odds and Ends', issue: 'PO-531560 "very urgent, dispatch today from Tarapur… need it tomorrow"; Order 523483 (10-Jul) ageing' },
  { category: 'dispatch', severity: 'High', account: 'Sham Emp', issue: 'PO-519433 Delicate Sheers — "dispatch today by air"; "**SIR STILL WAITING**"; mill confirmation pending' },
  { category: 'dispatch', severity: 'Med', account: 'Decor India (Noida)', issue: '"Dispatch today, ship to Panipat" → "third party not possible" → order cancelled & re-routed via Noida' },
  { category: 'dispatch', severity: 'Med', account: 'Nirmals / Malik / Gallery One / Kapaas', issue: 'Neutral AID "still not dispatched"; "531811 dispatch urgently"; "PLS DISPATCH TODAY"; Platina urgent air' },
  { category: 'quality', severity: 'High', account: 'Ganpati Exc', issue: '"**Goods Returned** — Debit note no.3 against inv 1702389076 dated 25-Jul" → CN to be processed on receipt' },
  { category: 'quality', severity: 'Med', account: 'Dwindo / SKD', issue: 'Demanding **same-lot** fabric (Comfort-4 Sr 405; PO-531940 "same lot as invoice") — pre-empting shade variation' },
  { category: 'other', severity: 'High', account: 'Portal / QR / punch outage (~12 customers)', issue: 'Ashoka "order punch nahi ho raha"; Caliber "unable to punch, portal not working"; NPP "error in portal"; SKD "server error"; KF-Home "QR not working"' },
  { category: 'other', severity: 'Med', account: 'Mapping requests', issue: 'Golden Drape "ye book map nahi, QR se price nahi"; Bedding "kindly map, not showing"; Haryana "please map this catalogue"' },
  { category: 'other', severity: 'Med', account: 'Elementto', issue: '"Please **reconcile the ledger** and let me know if any bill or payment is missing"' },
]

const opportunities = [
  { category: 'bulk', value: 'High', account: 'Decor India (Noida)', signal: '**Project order** OR1788060 — Natural Jacquard **128 m** (have 67.4+44+11); "please CONF for dispatch"' },
  { category: 'bulk', value: 'High', account: 'MO Designs', signal: 'Linen Legacy sr-18 — **stock inquiry 300 m** (ETA 2-3 wks) — large pipeline to reserve & schedule' },
  { category: 'bulk', value: 'High', account: 'Sham Emp', signal: 'Delicate Sheers — **164 m** rolls (57+55.5+44.7+44.2); by-air — allocate & close' },
  { category: 'bulk', value: 'Med', account: 'Ganpati Exc', signal: 'Bible of Texture-14 — **82 m + 54 m** allocation done (project, discount pending)' },
  { category: 'bulk', value: 'Med', account: 'Deep Curtains / Caliber', signal: 'Maharaja-10 62 m + 61 m; Caliber/Jhills 110 m & 100 m stock checks in play' },
  { category: 'deal', value: 'High', account: 'KVT Furnishings', signal: '"Give us the **discount you provided earlier**… so that we can punch the order" — roll-rate agreed, one nod to close' },
  { category: 'deal', value: 'Med', account: 'Ganpati Exc', signal: '"Allow **project discount 5%** & punch this order" — approve to convert 136 m' },
  { category: 'deal', value: 'Low', account: 'Ambey Furnishing', signal: '"3.15×16 length, roll price — apply roll rate" — pricing nudge to close' },
  { category: 'newcollection', value: 'High', account: 'Orchid Furnishing', signal: 'Price-list + HSN for **6 new books**: Luxeloom, Texture Trove, Plushpalette, Sleekstitch, Polycraft, Threadscape' },
  { category: 'newcollection', value: 'Med', account: 'Elementto', signal: 'Blackout Curtains III — hanger AV checks (35.5 m ×2) — new-range adoption' },
  { category: 'newcollection', value: 'Low', account: 'Ashoka Foam / Deep Curtains', signal: 'Ashoka "share rates/RRP" (new range); Deep "Sarova 2 as catalogue?" (new pattern)' },
  { category: 'onboarding', value: 'Med', account: 'Gallery One, Hyderabad', signal: 'Portal **user-id set up** (galleryonehyderabad@…) — new customer going live' },
  { category: 'onboarding', value: 'Med', account: 'Instyle CLT / Haryana HL', signal: 'Instyle first PO Softweave-5, 39.2 m; Haryana "map this catalogue" → PO-531921' },
  { category: 'onboarding', value: 'Low', account: 'New "…Tuesday" groups', signal: 'Wave of newly-added customers (Ashish Foam, Colors, Kapaas, Odds & Ends, Dwindo…) — activate the footprint' },
  { category: 'convert', value: 'High', account: 'Caliber Group', signal: 'Tina: "**Pls confirm the order — stock is available**, and this enquiry was done 2 days before also" — sitting unconverted' },
  { category: 'convert', value: 'Med', account: 'Drapes & Spreads', signal: 'Silky Satin no-stock → "**Give Luscious Satin 2, same quantity**" → available — **sale saved** by substitution' },
  { category: 'convert', value: 'Low', account: 'Softzone / Colors', signal: 'Softzone Velvetlike discontinued → 2.8+2.2 accepted; Colors Wigan → offer alternative to save' },
]

// Demo lost business: the AI tags each row with a reason and lost / at_risk.
const lostBusiness = [
  { reason: 'stock', status: 'lost', customer: 'Deep Curtains', what: 'Sophisticated Jacquard 44 + Cocoon 24, main + sheet + Metallic Muse', metres: 0, quote: 'No stock for 4-5 weeks, cancel the main and sheet', move: 'Call today and offer Maharaja-10 (in stock) for the main fabric', owner: 'Sales, Telangana' },
  { reason: 'stock', status: 'lost', customer: 'Kapaas', what: 'Signature Velvet 3007, **18 m**', metres: 18, quote: 'Not in stock? Then leave it, will take another brand', move: 'Offer Velvetlike 07 for the same 18 m, dispatch today', owner: 'Stock desk' },
  { reason: 'delivery', status: 'lost', customer: 'Instyle CLT', what: 'Softweave-5 for a site install, **45 m**', metres: 45, quote: 'Needed by Friday, Monday dispatch is no use, we will manage locally', move: 'Call and offer air delivery or Noida pickup for their next site order', owner: 'Dispatch' },
  { reason: 'delay', status: 'lost', customer: 'SKD', what: 'Order blocked two days by portal errors, **60 m**', metres: 60, quote: 'Server error since yesterday, placed it elsewhere', move: 'Call, say sorry and take their next order on phone', owner: 'Order desk' },
  { reason: 'followup', status: 'lost', customer: 'Gagan Furnishing', what: 'Rate enquiry for Linen Legacy, **32 m**', metres: 32, quote: 'Asked rate 3 days back, no reply, order given to other dealer', move: 'Send the rate today and ask what they need next', owner: 'Sales, Hyderabad' },
  { reason: 'stock', status: 'at_risk', customer: 'Colors', what: 'Wigan Sr.22, discontinued, **25 m**', metres: 25, quote: 'Material discontinued? Any possibility to get from dealers?', move: 'Send a photo of the closest shade in stock today', owner: 'Stock desk' },
  { reason: 'stock', status: 'at_risk', customer: 'KVT Furnishings', what: 'Wigan balance, ETA slipped to 15-Sept', metres: 0, quote: 'Website shows August, portal shows 15-Sept. Customer is waiting', move: 'Give one firm date in writing and offer an in-stock option', owner: 'Stock desk' },
  { reason: 'delivery', status: 'at_risk', customer: 'MO Designs', what: 'Linen Legacy sr-18, **300 m**, ETA 2-3 weeks', metres: 300, quote: 'Need 300 m, how soon can you give?', move: 'Book the first lot today and give them delivery dates', owner: 'Dispatch' },
  { reason: 'delivery', status: 'at_risk', customer: 'Odds and Ends', what: 'PO-531560, urgent from Tarapur', metres: 0, quote: 'Very urgent, dispatch today, need it tomorrow', move: 'Dispatch today and send the LR copy by 6 pm', owner: 'Dispatch' },
  { reason: 'delay', status: 'at_risk', customer: 'Sham Emp', what: 'Delicate Sheers by air, **164 m**', metres: 164, quote: 'Sir still waiting', move: 'Get the mill to confirm today and send the dispatch date', owner: 'Order desk' },
  { reason: 'delay', status: 'at_risk', customer: 'Ganpati Exc', what: 'Bible of Texture-14 project, **136 m**, waiting on a 5% discount', metres: 136, quote: 'Allow project discount 5% and punch this order', move: 'Approve the 5% discount today and book the order', owner: 'Pricing' },
  { reason: 'followup', status: 'at_risk', customer: 'Caliber Group', what: 'Order on available stock, **110 m**', metres: 110, quote: 'Pls confirm the order, stock is available, this enquiry was done 2 days before also', move: 'Confirm and book the 110 m before noon', owner: 'Sales, Hyderabad' },
  { reason: 'followup', status: 'at_risk', customer: 'HomeStore / Orchid', what: 'Price list + HSN for 6 new books', metres: 0, quote: 'Need price list and samples for the 6 new books', move: 'Send the price list today and courier the sample books', owner: 'Sales, Hyderabad' },
]
const lostReasons = [
  { reason: 'stock', pattern: 'We say "no stock" (Wigan, Signature Velvet) but do not offer anything else.', action: '**Offer an in-stock option** with every no-stock reply.', owner: 'Stock desk' },
  { reason: 'delivery', pattern: 'Customers with a site date (Instyle, MO Designs) cannot wait for normal dispatch.', action: '**Offer air, pickup or part delivery** when a customer gives a date.', owner: 'Dispatch' },
  { reason: 'delay', pattern: 'Orders wait on us: portal errors, mill replies and discount approvals.', action: '**Approve discounts the same day** and take orders on phone when the portal is down.', owner: 'Order desk' },
  { reason: 'followup', pattern: 'Rate and price-list questions wait 2-3 days, so the order goes to another dealer.', action: '**Reply to every rate or stock question the same day**, even just with a time.', owner: 'Sales' },
]

function build() {
  const rv = regionView({ groups, escalations, opportunities, lost: lostBusiness, aiRegions: SAMPLE_REGION_READ, ai: true, regionFor: sampleRegion })
  const data = {
    title: 'Customer Chat Review (SAMPLE)',
    subtitle: 'Sample report for email/format testing · not from live data',
    tagLine: `Window: 31-Jul-2026 → 02-Aug-2026  |  ${rv.customers} customers handled  |  ~554 messages  |  28 orders processed`,
    windowShort: 'SAMPLE',
    kpis: [
      { value: String(rv.customers), label: 'Unique customers handled' },
      { value: '~554', label: 'Messages (1d)' },
      { value: '28', label: 'Orders processed', cls: 'green' },
      { value: String(SAMPLE_REQUESTS.open.length), label: 'Open requests (customers waiting)', cls: 'amber' },
      { value: '5', label: 'Customers lost', cls: 'red' },
      { value: '12', label: 'Portal/QR/mapping outage', cls: 'red' },
      { value: '12', label: 'Stock-out / discontinued', cls: 'amber' },
      { value: '17', label: 'Opportunities to win', cls: 'green' },
    ],
    banner: [
      { tone: 'bad', label: 'Portal / QR / mapping outage', text: '~12 customers could not punch orders / see prices — "order punch nahi ho raha", "app not working", "QR se price nahi aa rahi".' },
      { tone: 'warn', label: 'Stock missing / discontinued', text: '~12 customers hit no-stock / discontinued / far ETAs (15-Sept, 24-Aug); some cancelled — lost Diwali-run demand.' },
      { tone: 'good', label: 'Opportunities to win', text: '~17 customers showing winnable demand — bulk/project orders (128 m, 300 m), deals awaiting a discount nod, 6 new-book price-list requests.' },
    ],
    groups: rv.groups,
    regions: rv.regions,
    orders: orderView(SAMPLE_ORDERS),
    requests: SAMPLE_REQUESTS,
    lost: { rows: rv.lost, reasons: lostReasons, headline: '**Reply to every customer the same day.** Slow replies already lost Gagan and SKD, and 8 customers with 735 m of orders are waiting on us right now.' },
    escalations: rv.escalations,
    escalationCounts: [{ category: 'other', count: 13 }, { category: 'stock', count: 12 }, { category: 'dispatch', count: 8 }, { category: 'quality', count: 3 }],
    opportunities: rv.opportunities,
    opportunityCounts: [{ category: 'bulk', count: 6 }, { category: 'convert', count: 5 }, { category: 'newcollection', count: 4 }, { category: 'onboarding', count: 4 }, { category: 'deal', count: 3 }],
    actionsFix: [
      '**Restore portal / QR / mapping** — ~12 customers couldn\'t punch or price. Biggest lost-order risk into Diwali.',
      '**Align website vs portal ETAs** (KVT saw Aug on web, 15-Sept on portal).',
      '**Clear Sham Emp & Odds-and-Ends dispatch delays** ("STILL WAITING" / 10-Jul ageing).',
    ],
    actionsWin: [
      '**Approve KVT & Ganpati discounts today** — converts ~136 m + KVT balance sitting on one nod.',
      '**Chase Caliber\'s unconfirmed "available" order** (flagged 2 days old) to a PO before they source elsewhere.',
      '**Reserve stock for the 128 m project (Decor India) & 300 m Linen Legacy (MO Designs)** pipeline.',
      '**Fast-track Orchid\'s 6-book price-list + samples** — new assortment adoption pre-Diwali.',
    ],
    actionsStructural: [
      '**Live discontinued-SKU list + alternatives** (Verona, Wigan, Supervio, Velvetlike).',
      '**Default substitution playbook** — Luscious-Satin-for-Silky-Satin type saves, offered proactively.',
      '**Proactive dispatch milestones** + same-lot/batch guarantee at dispatch.',
    ],
    ai: true,
    footerNote: 'SAMPLE report generated by Sonar for testing — not from live chat data. Escalations in 4 categories; Opportunities in 5. Unique customers handled = groups where the customer posted at least once; each group counts once. Opportunity signals are inferential — validate against ERP. Confidential — internal use only.',
  }
  const summary = { title: data.title, windowShort: data.windowShort, verdict: data.banner.map((b) => b.text).join(' ').replace(/\*\*([^*]+)\*\*/g, '$1'), kpis: data.kpis }
  return { html: renderReport(data), summary, stats: { messages: 554, chats: groups.length } }
}

module.exports = { build }
