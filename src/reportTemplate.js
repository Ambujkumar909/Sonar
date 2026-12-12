// =============================================================
//  Sonar — "Customer Chat Review" report template (v3).
//  One combined report: banner, KPIs, three bar charts, categorized
//  ESCALATIONS (4 buckets) + OPPORTUNITIES (5 buckets), all-groups table
//  and 3-column recommendations.
//
//  Built to render the same everywhere the report is opened: browsers,
//  phones, the dashboard iframe and Outlook's attachment preview. So:
//  no JavaScript (charts are plain HTML bars), no CSS variables or grid
//  (old Outlook/IE engines ignore them) and system fonts only (the report
//  CSP allows no font downloads). Colours live in the T token object below.
// =============================================================

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
function md(s) {
  return esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<i>$1</i>')
}

// ---- tokens (written into the CSS as literals so legacy engines get them) ----
const T = {
  mast: '#0c2330', mastInk: '#f7fafb', mastSoft: '#a9bcc6', mastLine: '#2e4a58',
  page: '#e8ecee', sheet: '#fcfdfd', line: '#e3e7ea', lineSoft: '#edf0f2', well: '#f5f7f8',
  ink: '#14202a', ink2: '#3d4a55', muted: '#66727d', faint: '#8d97a0',
  accent: '#0f7a84',
  ordMast: '#0d3324', ordSoft: '#a7c9b8', ordLine: '#2a5443',
  lostMast: '#3a1512', lostSoft: '#dcb3ac', lostLine: '#5e2a24',
  sans: `"Segoe UI Variable Text","Segoe UI",-apple-system,BlinkMacSystemFont,"Helvetica Neue",Helvetica,Arial,sans-serif`,
  display: `"Segoe UI Variable Display","Segoe UI",-apple-system,BlinkMacSystemFont,"Helvetica Neue",Helvetica,Arial,sans-serif`,
}
// Semantic tones: solid (bars, rails), tint (pill/panel ground), text (on tint), mast (on the dark masthead).
const TONE = {
  red: { solid: '#b42318', tint: '#fdecea', text: '#8a1c13', mast: '#f06a5e' },
  amber: { solid: '#b7791f', tint: '#fdf3e1', text: '#7a4f0f', mast: '#f2b441' },
  green: { solid: '#1e7f4f', tint: '#e6f4ec', text: '#145c38', mast: '#3cc286' },
  blue: { solid: '#2563a6', tint: '#e8f0fa', text: '#1b4a7c', mast: '#7fb2e8' },
  purple: { solid: '#6a4c9c', tint: '#f0ebf8', text: '#4e3878', mast: '#a68be0' },
  grey: { solid: '#8a939c', tint: '#eef0f2', text: '#4f5861', mast: '#9aa8b2' },
  teal: { solid: T.accent, tint: '#e3f2f3', text: '#0b5c63', mast: '#5fb7c0' },
}
const PILL_TONE = { 'p-red': 'red', 'p-amber': 'amber', 'p-green': 'green', 'p-blue': 'blue', 'p-purple': 'purple', 'p-grey': 'grey' }
const pillColor = (cls) => (TONE[PILL_TONE[cls]] || TONE.teal).solid

// Fixed category definitions (title + styling) — the template owns these so the
// output is exact regardless of AI ordering. AI only tags each row's category.
const ESC_CATS = [
  { key: 'stock', title: '① Stock Missing / Not Available', tone: 'amber' },
  { key: 'dispatch', title: '② Dispatch Issue', tone: 'blue' },
  { key: 'quality', title: '③ Quality Issue', tone: 'red' },
  { key: 'other', title: '④ All Other Issues (Portal / QR / Mapping · Ledger · Rate)', tone: 'purple' },
]
const ESC_MIX = { other: { label: 'All other (Portal/QR/Map)', tone: 'purple' }, stock: { label: 'Stock missing / not avail.', tone: 'amber' }, dispatch: { label: 'Dispatch issue', tone: 'blue' }, quality: { label: 'Quality issue', tone: 'red' } }
const OPP_CATS = [
  { key: 'bulk', title: '① Bulk / Project High-Value Demand' },
  { key: 'deal', title: '② Deal-at-Close (discount / scheme pending)' },
  { key: 'newcollection', title: '③ New-Collection / Assortment Expansion' },
  { key: 'onboarding', title: '④ New-Customer / Onboarding (channel growth)' },
  { key: 'convert', title: '⑤ Convert & Save (available-but-unconfirmed + substitution)' },
]
// Lost business: the four reasons, in the order the report reads them.
// Lost business: the four reasons, named the way a sales person would say them.
const LOST_CATS = [
  { key: 'stock', title: 'No stock', sub: 'Item not available or discontinued', tone: 'amber' },
  { key: 'delivery', title: 'Delivery too late', sub: 'Our date did not suit them', tone: 'blue' },
  { key: 'delay', title: 'We were slow', sub: 'Approval, portal or dispatch held it up', tone: 'purple' },
  { key: 'followup', title: 'No follow-up', sub: 'They asked, nobody came back', tone: 'red' },
]
const OPP_MIX = { bulk: 'Bulk / Project high-value', convert: 'Convert & save', newcollection: 'New-collection / assortment', onboarding: 'New-customer / onboarding', deal: 'Deal-at-close (discount)' }
const sevTone = (s) => (String(s).toLowerCase().startsWith('h') ? 'red' : 'amber')
const KPI_TONE = { red: 'red', amber: 'amber', green: 'green', purple: 'purple' }
const BANNER_TONE = { good: 'green', warn: 'amber', bad: 'red' }

const pill = (tone, text) => `<span class="pill t-${tone}">${esc(text)}</span>`

const toneCss = Object.entries(TONE).map(([k, c]) =>
  `.t-${k}{background:${c.tint};color:${c.text}}.g-${k}{background:${c.tint}}.r-${k}{border-left-color:${c.solid}}.k-${k}{border-top-color:${c.mast}}.h-${k}{color:${c.solid}}`).join('\n')

const CSS = `/* Hallmark · redesign: full · scope: document · theme: custom · idea: "signal from noise — hundreds of chats read down to a few signals, set like a printed dossier" · vibe: "calm, exact, executive, harbour navy" · paper: cool grey desk, white sheet · accent: harbour teal ${T.accent} · faces: system sans (report CSP allows no font downloads) · posture: light/grotesk/chromatic-teal · copy: verbatim (titles, notes and data are the report's own) */
/* critique: the old report was a dashboard skin (navy gradient, shadowed tiles, uppercase tracked labels, JS charts that vanish in Outlook preview); this one is a document: one sheet, hairline rules, figures set large, bars that need no script */
/* note 48 · colours are written as literals from the T token object in reportTemplate.js: Outlook's attachment preview runs the legacy IE engine, which drops CSS custom properties, so a :root token block would leave the report colourless there */
html,body{overflow-x:clip}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:${T.sans};background:${T.page};color:${T.ink};font-size:15px;line-height:1.5;-webkit-text-size-adjust:100%;text-size-adjust:100%;font-variant-numeric:tabular-nums lining-nums}
b{font-weight:600;color:${T.ink}}
.sheet{max-width:1200px;margin:28px auto 40px;background:${T.sheet};box-shadow:0 1px 2px rgba(12,35,48,.06),0 12px 40px rgba(12,35,48,.08)}

/* masthead */
.mast{background:${T.mast};color:${T.mastInk};padding:36px 44px 0}
.brand{font-size:13px;font-weight:600;color:${T.mastSoft};margin-bottom:24px}
.brand span{color:${TONE.teal.mast}}
.mast h1{font-family:${T.display};font-size:34px;line-height:1.15;font-weight:600;letter-spacing:-.3px;overflow-wrap:break-word;min-width:0;max-width:880px;text-wrap:balance}
.sub{color:${T.mastSoft};font-size:14px;margin-top:12px}
.sub span{display:inline-block;margin-right:20px}
.tags{margin-top:16px}
.tag{display:inline-block;border:1px solid ${T.mastLine};border-radius:999px;padding:4px 12px;margin:0 8px 8px 0;font-size:13px;color:${T.mastInk}}
.kpis{display:-ms-flexbox;display:flex;-ms-flex-wrap:wrap;flex-wrap:wrap;margin:28px -44px 0;border-top:1px solid ${T.mastLine}}
.kpi{-ms-flex:1 1 0%;flex:1 1 0%;min-width:0;padding:20px 24px 24px;border-right:1px solid ${T.mastLine};border-top:3px solid ${TONE.teal.mast};margin-top:-1px}
.kpi:last-child{border-right:0}
.kpi .v{font-family:${T.display};font-size:36px;line-height:1.05;font-weight:300;letter-spacing:-.5px;color:${T.mastInk};overflow-wrap:break-word}
.kpi .l{font-size:13px;line-height:1.35;color:${T.mastSoft};margin-top:8px}

/* body */
.body{padding:32px 44px 40px}
.banner{display:-ms-flexbox;display:flex;-ms-flex-wrap:wrap;flex-wrap:wrap;margin:0 -8px 8px}
.bcell{width:33.333%;padding:0 8px 16px}
.b{height:100%;border-left-width:4px;border-left-style:solid;padding:16px;font-size:14.5px;line-height:1.5;color:${T.ink2}}
.b .bl{display:block;font-weight:600;font-size:14.5px;margin-bottom:4px}
.ainote{background:${TONE.teal.tint};border-left:4px solid ${T.accent};padding:16px;font-size:14.5px;color:${TONE.teal.text};margin-bottom:24px}
.ainote b{color:${TONE.teal.text}}
.row{display:-ms-flexbox;display:flex;-ms-flex-wrap:wrap;flex-wrap:wrap;margin:0 -16px}
.col{padding:0 16px}
.w12{width:100%}.w8{width:66.666%}.w4{width:33.333%}
.sec{border-top:1px solid ${T.line};padding:28px 0 32px}
.sec h2{font-family:${T.display};font-size:19px;line-height:1.3;font-weight:600;color:${T.ink};overflow-wrap:break-word;min-width:0;text-wrap:balance}
.note{font-size:13.5px;color:${T.muted};margin:4px 0 16px;max-width:760px}
.nodata{color:${T.faint};font-size:14px;padding:20px 0}

/* bar charts — plain HTML, scale = widest bar */
.bars{width:100%;border-collapse:collapse}
.bars td{padding:8px 0;vertical-align:middle;border:0}
.bars .bl{width:38%;padding-right:16px;font-size:13px;line-height:1.3;color:${T.ink2};overflow-wrap:anywhere}
.bars .bt{background:transparent}
.track{background:${T.lineSoft};height:12px;border-radius:6px}
.bar{height:12px;border-radius:6px;min-width:3px}
.bars .bv{width:48px;padding-left:12px;text-align:right;font-size:13px;font-weight:500;color:${T.ink}}
.axis{font-size:12.5px;color:${T.muted};margin-top:12px;padding-left:38%}

/* tables */
.tw{width:100%}
table.rt{width:100%;border-collapse:collapse;font-size:14px}
.rt th{text-align:left;font-weight:600;font-size:12.5px;color:${T.muted};padding:0 12px 12px 0;border-bottom:1px solid ${T.line}}
.rt td{text-align:left;padding:12px 12px 12px 0;border-bottom:1px solid ${T.lineSoft};vertical-align:top;line-height:1.5}
.rt td.tx{color:${T.ink2}}
.rt td.acc,.rt td.nm{font-weight:500;color:${T.ink}}
.rt td.msgs{color:${T.ink};white-space:nowrap}
.rt tr.catrow td{background:${T.well};border-left-width:3px;border-left-style:solid;padding:8px 12px;font-weight:500;font-size:13.5px;color:${T.ink};border-bottom:0}
.rt tr.catrow + tr td{border-top:0}
.pill{display:inline-block;padding:2px 12px;border-radius:999px;font-size:12.5px;line-height:1.5;font-weight:500;white-space:nowrap}

/* recommendations */
.recos{display:-ms-flexbox;display:flex;-ms-flex-wrap:wrap;flex-wrap:wrap;margin:8px -12px 0}
.rcol{width:33.333%;padding:0 12px}
.rbox{border-top:3px solid;padding-top:16px;height:100%}
.rbox h3{font-size:15px;font-weight:600;margin-bottom:8px}
.rbox ol{padding-left:20px;font-size:14px;color:${T.ink2}}
.rbox li{margin:0 0 12px;padding-left:2px;line-height:1.5}

/* regions at a glance — one card per sales region, coloured rail = region identity */
.rgs{display:-ms-flexbox;display:flex;-ms-flex-wrap:wrap;flex-wrap:wrap;margin:8px -8px 0}
.rgc{width:33.333%;padding:0 8px 16px}
.rg{height:100%;background:${T.well};border-top:4px solid;padding:16px 16px 18px}
.rg .rn{font-size:15px;font-weight:600;line-height:1.3;color:${T.ink}}
.rg .rv{font-family:${T.display};font-size:30px;line-height:1.1;font-weight:300;letter-spacing:-.4px;color:${T.ink};margin-top:10px}
.rg .rv span{font-family:${T.sans};font-size:13px;font-weight:400;letter-spacing:0;color:${T.muted};margin-left:6px}
.rg .rgm{font-size:13px;color:${T.muted};margin-top:2px}
.rg .share{background:${T.line};height:8px;border-radius:4px;margin-top:12px}
.rg .share div{height:8px;border-radius:4px;min-width:3px}
.rg .rgp{margin-top:12px}
.rg .rgp .pill{margin:0 6px 6px 0}
.rg .rgs1{font-size:13.5px;line-height:1.5;color:${T.ink2};margin-top:6px}
.rgt{display:block;font-size:12.5px;font-weight:500;line-height:1.4;margin-top:4px}
.rdot{display:inline-block;width:8px;height:8px;border-radius:4px;margin-right:6px;vertical-align:1px}

/* orders processed — the showcase: a deep-green summary panel, charts, then every order */
.oh{background:${T.ordMast};color:#f2faf6;padding:28px 28px 24px;margin-top:16px;display:-ms-flexbox;display:flex;-ms-flex-wrap:wrap;flex-wrap:wrap;-ms-flex-align:center;align-items:center}
.oh .ohl{width:34%;padding-right:24px}
.oh .eyb{font-size:13px;font-weight:600;color:${TONE.green.mast}}
.oh .big{font-family:${T.display};font-size:72px;line-height:1;font-weight:300;letter-spacing:-1.5px;color:#ffffff;margin-top:8px}
.oh .cap{font-size:13.5px;line-height:1.45;color:${T.ordSoft};margin-top:10px}
.oh .ohr{width:66%;display:-ms-flexbox;display:flex;-ms-flex-wrap:wrap;flex-wrap:wrap;border-left:1px solid ${T.ordLine}}
.oh .st{width:33.333%;padding:12px 20px 14px;border-bottom:1px solid ${T.ordLine}}
.oh .st:nth-last-child(-n+3){border-bottom:0}
.oh .sv{font-family:${T.display};font-size:26px;line-height:1.15;font-weight:400;color:#ffffff;overflow-wrap:anywhere}
.oh .sv small{font-family:${T.sans};font-size:13px;font-weight:400;color:${T.ordSoft};margin-left:4px}
.oh .svs{font-size:20px;line-height:1.3}
.nw{white-space:nowrap}
.oh .sl{font-size:12.5px;line-height:1.35;color:${T.ordSoft};margin-top:4px}
.cols{width:100%;border-collapse:collapse;table-layout:fixed;margin-top:8px}
.cols td{vertical-align:bottom;text-align:center;padding:0 2px;border:0}
.cols .cn{font-size:12px;font-weight:600;color:${T.ink};padding-bottom:4px}
.cols .cb{background:${TONE.green.solid};border-radius:3px 3px 0 0;margin:0 auto;max-width:40px}
.cols .cz{background:${T.line};height:2px;margin:0 auto;max-width:40px}
.cols tr.cl td{vertical-align:top;border-top:1px solid ${T.line};padding-top:8px;font-size:11.5px;line-height:1.3;color:${T.muted}}
.cols tr.cl td b{display:block;font-size:12px;font-weight:600;color:${T.ink2}}
/* open requests: navy panel, one age bar, then who is waiting and who closed today */
.oh.rq{background:${T.mast}}
.oh.rq .eyb{color:${TONE.amber.mast}}
.oh.rq .cap,.oh.rq .sl{color:${T.mastSoft}}
.oh.rq .cap b{color:${TONE.red.mast};font-weight:500}
.oh.rq .ohr,.oh.rq .st{border-color:${T.mastLine}}
.oh.rq .st{width:50%}
.oh.rq .age{width:100%;margin-top:24px;padding-top:20px;border-top:1px solid ${T.mastLine}}
.ageh{font-size:13px;color:${T.mastSoft};margin-bottom:8px}
.agebar{width:100%;border-collapse:separate;border-spacing:2px 0;table-layout:fixed;margin:0 -2px}
.agebar td{height:12px;padding:0;border:0;font-size:0;line-height:0}
.agebar td:first-child{border-radius:3px 0 0 3px}.agebar td:last-child{border-radius:0 3px 3px 0}
.agek{margin-top:12px;font-size:13px;color:${T.mastSoft}}
.agek span{display:inline-block;margin:0 20px 4px 0;white-space:nowrap}
.agek i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:8px;vertical-align:-1px}
.agek b{color:#ffffff;font-weight:500;margin-left:4px}
.rqh{font-family:${T.display};font-size:16px;font-weight:600;color:${T.ink};margin:28px 0 4px}
.rqh span{font-weight:400;color:${T.muted};margin-left:8px}
.rt tr.grp td{padding:8px 12px;font-weight:500;font-size:13.5px;border-bottom:0}
.rt tr.grp td span{font-weight:400;margin-left:8px}
.rt tr.grp.g-red td{background:${TONE.red.tint};color:${TONE.red.text}}
.rt tr.grp.g-amber td{background:${TONE.amber.tint};color:${TONE.amber.text}}
.rt td.age{white-space:nowrap}
.rt.qt td.ono{color:${T.muted}}
.rt td.tx .ask{display:block;margin-top:4px;font-size:13px;color:${T.muted}}
.rt td.otm .dt{display:block;font-size:12.5px;color:${T.muted}}
.oid{display:inline-block;font-family:Consolas,"SF Mono",Menlo,"Roboto Mono","Courier New",monospace;font-size:13.5px;font-weight:600;letter-spacing:.2px;color:${TONE.green.text};background:${TONE.green.tint};border:1px solid #bfe1cc;border-radius:6px;padding:3px 10px;white-space:nowrap}
.rt td.ono{color:${T.faint};font-size:13px;white-space:nowrap}
.rt td.otm{white-space:nowrap;color:${T.ink2}}
.rt td.pby{color:${T.muted};font-size:13.5px}
.rt tr.dayrow td{background:${TONE.green.tint};border-left:3px solid ${TONE.green.solid};padding:8px 12px;font-weight:600;font-size:13.5px;color:${TONE.green.text};border-bottom:0}
.rt tr.dayrow td span{font-weight:400;color:${T.muted};margin-left:8px}
/* lost business: one oxblood panel split into gone and still saveable, the first move, then the three moves for today, the reasons ranked, and who to call */
.oh.lb{background:${T.lostMast};display:block;padding:0}
.lbs{display:-ms-flexbox;display:flex;-ms-flex-wrap:wrap;flex-wrap:wrap}
.lbc{width:50%;padding:28px 28px 24px}
.lbc + .lbc{border-left:1px solid ${T.lostLine}}
.lbk{font-size:14px;font-weight:600}
.lbc .big{margin-top:8px}
.lbc .big span{font-family:${T.sans};font-size:16px;font-weight:400;letter-spacing:0;color:${T.lostSoft};margin-left:12px}
.lbc .cap{color:${T.lostSoft};font-size:14px}
.lbc .cap b{color:#ffffff;font-weight:600}
.lbd{border-top:1px solid ${T.lostLine};padding:24px 28px}
.lbh{font-size:14px;font-weight:600;color:${TONE.amber.mast}}
.lbt{font-family:${T.display};font-size:22px;line-height:1.4;font-weight:400;color:#ffffff;margin-top:8px;max-width:880px;text-wrap:pretty}
.lbt b{color:#ffffff;font-weight:600}
.oh.lb .age{width:auto;margin:0;padding:20px 28px 24px;border-top:1px solid ${T.lostLine}}
.oh.lb .ageh,.oh.lb .agek{color:${T.lostSoft}}
.tm{display:-ms-flexbox;display:flex;-ms-flex-wrap:wrap;flex-wrap:wrap;margin:12px -8px 0}
.tmc{width:33.333%;padding:0 8px 16px}
.tmt{height:100%;border:1px solid ${T.line};border-top:3px solid ${TONE.green.solid};background:${T.sheet};padding:16px 20px 20px}
.tmn{font-family:${T.display};font-size:30px;line-height:1;font-weight:300;color:${TONE.green.solid}}
.tma{font-size:16px;line-height:1.4;font-weight:600;color:${T.ink};margin-top:12px}
.tmw{font-size:14px;color:${T.ink2};margin-top:8px}
.tmg{display:inline-block;margin-top:12px;font-size:13.5px;font-weight:600;color:${TONE.green.text};background:${TONE.green.tint};border-radius:6px;padding:4px 10px}
.tmo{font-size:12.5px;color:${T.muted};margin-top:8px}
.rqh .tot{color:${TONE.green.text};font-weight:600}
.lrs{display:-ms-flexbox;display:flex;-ms-flex-wrap:wrap;flex-wrap:wrap;margin:12px -8px 0}
.lrc{width:25%;padding:0 8px 16px}
.lr{height:100%;background:${T.well};border-top:3px solid;padding:16px 16px 20px}
.lr .lrn{font-size:16px;font-weight:600;line-height:1.3}
.lr .lrsub{font-size:12.5px;color:${T.muted};margin-top:2px}
.lr .top{display:inline-block;font-size:12px;font-weight:600;color:${TONE.red.text};background:${TONE.red.tint};border-radius:6px;padding:2px 8px;margin-left:8px;vertical-align:2px}
.lr .lrv{font-family:${T.display};font-size:30px;line-height:1.1;font-weight:300;letter-spacing:-.4px;color:${T.ink};margin-top:12px}
.lr .lrv span{font-family:${T.sans};font-size:13px;font-weight:400;letter-spacing:0;color:${T.muted};margin:0 16px 0 6px}
.lr .lrm{font-size:13px;color:${T.muted};margin-top:4px}
.lr .lrl{font-size:12.5px;font-weight:600;color:${T.muted};margin-top:12px}
.lr .lrp{font-size:13.5px;line-height:1.5;color:${T.ink2};margin-top:12px;padding-top:12px;border-top:1px solid ${T.line}}
.lr .lrp .lrl{margin:0 0 2px}
.lr .lra{font-size:13.5px;line-height:1.5;color:${T.ink};margin-top:12px}
.lr .lra .fx{display:block;font-size:12.5px;font-weight:600;margin-bottom:2px}
.lr .lro{font-size:12.5px;color:${T.muted};margin-top:8px}
.lr .lrq{font-size:12.5px;line-height:1.45;color:${TONE.red.text};margin-top:8px}
.rt td.tx .qt1{display:block;font-size:14px;color:${T.ink2}}
.rt td.tx .wh{display:block;margin-top:4px;font-size:13px;color:${T.muted}}
.rt td.mv{color:${T.ink};font-weight:500}
.rt td.mv .gain{display:inline-block;margin-top:6px;font-size:13px;font-weight:600;border-radius:6px;padding:2px 8px}
.rt td.mv .own{display:block;margin-top:4px;font-size:12.5px;font-weight:400;color:${T.muted}}
.lbtop .sec{border-top:0;padding-top:0}
.nolist{list-style:none;margin-top:8px}
.nolist li{display:-ms-flexbox;display:flex;-ms-flex-pack:justify;justify-content:space-between;padding:10px 0;border-bottom:1px solid ${T.lineSoft};font-size:14px;color:${T.ink}}
.nolist li span{color:${T.muted};font-size:13px;white-space:nowrap;margin-left:12px}
.foot{border-top:1px solid ${T.line};padding-top:20px;font-size:12.5px;line-height:1.6;color:${T.muted};max-width:900px}
${toneCss}
.k-none{border-top-color:${TONE.teal.mast}}

/* laptop / tablet */
@media (max-width:1050px){
  .mast{padding:28px 28px 0}.kpis{margin:24px -28px 0}.body{padding:28px 28px 32px}
  .kpi{-ms-flex:none;flex:none;width:33.333%;border-bottom:1px solid ${T.mastLine}}
  .kpi:nth-child(3n){border-right:0}
  .w8,.w4{width:100%}
  .bcell{width:100%}
  .rcol{width:100%;margin-bottom:20px}
  .oh .ohl{width:100%;padding:0 0 20px}
  .oh .ohr{width:100%;border-left:0;border-top:1px solid ${T.ordLine}}
  .lrc{width:50%}
  .tmc{width:100%}
}
/* phones — the report is also read inside a ~360px iframe and Outlook mobile */
@media (max-width:640px){
  .sheet{margin:0;box-shadow:none}
  .mast{padding:24px 16px 0}.kpis{margin:20px -16px 0}.body{padding:20px 16px 28px}
  .brand{margin-bottom:16px}
  .mast h1{font-size:25px}
  .sub{font-size:13px}.tag{font-size:12.5px;padding:4px 12px}
  .kpi{width:50%;padding:16px 16px 20px}
  .kpi:nth-child(3n){border-right:1px solid ${T.mastLine}}
  .kpi:nth-child(2n){border-right:0}
  .kpi .v{font-size:30px}
  .sec{padding:24px 0}
  .sec h2{font-size:17.5px}
  .bars .bl{width:44%;font-size:12.5px}.axis{padding-left:44%}
  /* tables stack into per-row cards: name + pill on one line, text underneath */
  .rgc{width:50%}
  .rg .rv{font-size:26px}
  .rt thead{display:none}
  .rt,.rt tbody{display:block;width:100%}
  .rt tr{display:-ms-flexbox;display:flex;-ms-flex-wrap:wrap;flex-wrap:wrap;-ms-flex-align:center;align-items:center;padding:12px 0;border-bottom:1px solid ${T.lineSoft}}
  .rt td{display:block;border:0;padding:0;overflow-wrap:anywhere}
  .rt td.acc{-ms-flex-order:1;order:1;-ms-flex:1 1 0%;flex:1 1 0%;min-width:0;font-size:14.5px;margin-right:12px}
  .rt td.nm{-ms-flex-order:1;order:1;width:100%;font-size:14.5px;margin-bottom:8px}
  .rt td.msgs{-ms-flex-order:2;order:2;font-size:13px;font-weight:400;color:${T.muted};margin-right:12px}
  .rt td.msgs:after{content:" messages"}
  .rt td.pc{-ms-flex-order:3;order:3}
  .rt td.tx{-ms-flex-order:4;order:4;width:100%;margin-top:8px;font-size:14px}
  .rt tr.catrow{display:block;padding:0;border-bottom:0;margin-top:8px}
  .rt tr.catrow td{display:block;width:100%;padding:8px 12px}
  .oh{padding:20px 16px}
  .oh .big{font-size:60px}
  .oh .st{width:50%;padding:12px 12px 14px}
  .oh .st:nth-last-child(-n+3){border-bottom:1px solid ${T.ordLine}}
  .oh .st:nth-last-child(-n+2){border-bottom:0}
  .oh .sv{font-size:22px}
  .cols.many .cn{display:none}
  .cols tr.cl td{font-size:10.5px}.cols tr.cl td b{font-size:11px}.cols .cn{font-size:11px}
  .ot td.ono{display:none}
  .ot td.oidc{-ms-flex-order:1;order:1;-ms-flex:1 1 0%;flex:1 1 0%;min-width:0}
  .ot td.pc{-ms-flex-order:2;order:2}
  .ot td.acc{-ms-flex-order:3;order:3;width:100%;-ms-flex:none;flex:none;margin:8px 0 2px}
  .ot td.otm{-ms-flex-order:4;order:4;font-size:13px;color:${T.muted};margin-right:8px}
  .ot td.pby{-ms-flex-order:5;order:5;font-size:13px}
  .ot td.pby:before{content:"· "}
  .qt td.ono{display:none}
  .qt td.otm{-ms-flex-order:2;order:2;font-size:13px;color:${T.muted};margin-right:12px}
  .qt td.age{-ms-flex-order:3;order:3}
  .qt td.otm .dt{display:inline;margin-left:4px}
  .rt tr.grp{display:block;padding:0;border-bottom:0;margin-top:8px}
  .rt tr.grp td{display:block;width:100%}
  .ct td.oidc{-ms-flex-order:2;order:2;width:100%;margin-top:8px}
  .ct td.pc{-ms-flex-order:3;order:3;margin-top:8px}
  .oh.rq .st{width:50%}
  .oh.rq .st:nth-last-child(-n+3){border-bottom:0}
  .lrc{width:100%}
  .lbc{width:100%;padding:20px 16px}
  .lbc + .lbc{border-left:0;border-top:1px solid ${T.lostLine}}
  .lbd{padding:20px 16px}
  .oh.lb .age{padding:20px 16px}
  .lbt{font-size:18px}
  .lt td.ono{display:none}
  .lt td.pc{-ms-flex-order:2;order:2}
  .lt td.mv{-ms-flex-order:5;order:5;width:100%;margin-top:8px;padding:8px 12px;background:${T.well}}
  .rt tr.dayrow{display:block;padding:0;border-bottom:0;margin-top:8px}
  .rt tr.dayrow td{display:block;width:100%;padding:8px 12px}
}
@media print{
  body{background:${T.sheet}}
  .sheet{margin:0;box-shadow:none;max-width:none}
  .mast,.kpi,.b,.pill,.bar,.track,.catrow td,.ainote,.oh,.oid,.cb,.dayrow td,.agebar td,.agek i,.grp td,.lr,.tmt,.tmg,.gain,.top{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .rt tr,.bcell,.rcol,.kpi{page-break-inside:avoid;break-inside:avoid}
}`

// One horizontal bar chart as a table: label · bar · exact value. axis = the old chart's axis title.
function barChart(rows, axis) {
  const max = Math.max(1, ...rows.map((r) => Number(r.value) || 0))
  const body = rows.map((r) => {
    const pct = Math.max(1, Math.round(((Number(r.value) || 0) / max) * 1000) / 10)
    return `<tr><td class="bl">${esc(r.label)}</td><td class="bt"><div class="track"><div class="bar" style="width:${pct}%;background:${r.color}"></div></div></td><td class="bv">${esc(String(r.value))}</td></tr>`
  }).join('')
  return `<table class="bars">${body}</table><div class="axis">${esc(axis)}</div>`
}

// ---- Orders Processed: summary panel, charts and the full order list ----
function ordersSection(o, groups) {
  const n = (x) => Number(x || 0).toLocaleString('en-IN')
  const plural = (k, one, many) => `${n(k)} ${k === 1 ? one : many}`
  if (!o.total) {
    return `<section class="sec"><h2>Orders Processed</h2>
    <p class="note">Orders are counted from the order numbers posted in chat, e.g. <b class="nw">WS/DSO/26-27/14219 done</b> or <b class="nw">ND/DSO/26-27/5171</b>.</p>
    <div class="nodata">No order numbers were posted in this window.</div></section>`
  }
  const day = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' })
  const span = o.byDay.length > 1 ? `${day(o.byDay[0].day)} → ${day(o.byDay[o.byDay.length - 1].day)}` : day(o.byDay[0].day)
  const stat = (v, l, small = '', cls = '') => `<div class="st"><div class="sv${cls}">${v}${small ? `<small>${esc(small)}</small>` : ''}</div><div class="sl">${esc(l)}</div></div>`
  const stats = [
    stat(n(o.accounts), 'Customers that ordered'),
    stat(esc(String(o.perDay)), 'Orders per active day'),
    stat(o.busiest ? esc(day(o.busiest.day)) : '—', 'Busiest day', o.busiest ? `· ${o.busiest.n}` : ''),
    stat(o.peak && o.peak.n ? esc(o.peak.label) : '—', 'Peak processing time'),
    stat(n(o.repeatAccounts), 'Customers that ordered again', o.repeatAccounts ? `· ${n(o.repeatOrders)} orders` : ''),
    stat(o.series.map((x) => `<span class="nw">${esc(x.code)} ${n(x.n)}</span>`).join(' · '), 'By order series', '', ' svs'),
  ].join('')
  let h = `<section class="sec">
    <h2>Orders Processed</h2>
    <p class="note">Every order number posted in chat (e.g. <b class="nw">WS/DSO/26-27/14219 done</b>), counted once at the time it was first posted. Read straight from the chats — exact, not estimated.</p>
    <div class="oh">
      <div class="ohl"><div class="eyb">✓ Orders processed</div><div class="big">${n(o.total)}</div>
        <div class="cap">${esc(span)} · ${plural(o.accounts, 'customer', 'customers')}<br>${plural(o.activeDays, 'day', 'days')} with orders</div></div>
      <div class="ohr">${stats}</div>
    </div>
  </section>`

  // orders by day (columns) + time of day (bars)
  const max = Math.max(1, ...o.byDay.map((d) => d.n))
  const many = o.byDay.length > 14
  const dayChart = o.byDay.length > 1 ? `<table class="cols${many ? ' many' : ''}"><tr>${o.byDay.map((d) => `<td>${d.n ? `<div class="cn">${d.n}</div><div class="cb" style="height:${Math.max(4, Math.round((d.n / max) * 140))}px"></div>` : '<div class="cz"></div>'}</td>`).join('')}</tr>
      <tr class="cl">${o.byDay.map((d, i) => `<td>${many ? (i % 2 ? '' : `<b>${esc(d.label.split(' ')[0])}</b>`) : `<b>${esc(d.label)}</b>${esc(d.dow)}`}</td>`).join('')}</tr></table>` : ''
  const hours = o.byHour.filter((x) => x.n)
  const hourChart = barChart(hours.map((x) => ({ label: x.label, value: x.n, color: TONE.green.solid })), 'Orders processed (IST)')
  h += `<div class="row">`
  if (dayChart) h += `<section class="col w8"><div class="sec"><h2>Orders by Day</h2><p class="note">Orders processed each day${many ? ' (date shown on alternate days)' : ''}. Grey = no orders that day.</p>${dayChart}</div></section>`
  h += `<section class="col ${dayChart ? 'w4' : 'w12'}"><div class="sec"><h2>When Orders Get Processed</h2><p class="note">Time of day the order number was posted.</p>${hourChart}</div></section></div>`

  // top accounts + active accounts without an order
  const top = o.topAccounts.slice(0, 10)
  const ordered = new Set(o.topAccounts.map((a) => a.account))
  const quiet = (groups || []).filter((g) => g.is_group !== false && g.customer !== false && !ordered.has(g.group) && g.msgs > 0).sort((a, b) => b.msgs - a.msgs).slice(0, 10)
  h += `<div class="row">
    <section class="col ${quiet.length ? 'w8' : 'w12'}"><div class="sec"><h2>Top Ordering Customers</h2><p class="note">Customers with the most processed orders this window${o.topAccounts.length > 10 ? ` (top 10 of ${o.topAccounts.length})` : ''}.</p>
    ${barChart(top.map((a) => ({ label: a.account, value: a.n, color: TONE.green.solid })), 'Orders processed')}</div></section>`
  if (quiet.length) {
    h += `<section class="col w4"><div class="sec"><h2>Active, No Order Yet</h2><p class="note">Busiest groups this window with no order number posted — worth a sales follow-up.</p>
    <ol class="nolist">${quiet.map((g) => `<li>${esc(g.group)}<span>${n(g.msgs)} msgs</span></li>`).join('')}</ol></div></section>`
  }
  h += `</div>`

  // the full list, newest first, grouped by day
  let body = '', i = 0
  for (const x of o.list) {
    const same = o.list.filter((y) => y.day === x.day)
    if (same[0] === x) body += `<tr class="dayrow"><td colspan="6">${esc(x.dayLabel)}<span>${plural(same.length, 'order', 'orders')}</span></td></tr>`
    i++
    body += `<tr><td class="ono">${o.total - i + 1}</td><td class="oidc"><span class="oid">${esc(x.id)}</span></td><td class="acc">${esc(x.account)}</td><td class="otm">${esc(x.time)}</td><td class="pby">${esc(x.postedBy || '—')}</td><td class="pc">${pill('green', '✓ Processed')}</td></tr>`
  }
  h += `<section class="sec">
    <h2>All Processed Orders (${n(o.total)})</h2>
    <p class="note">Newest first, grouped by day. Time is IST, when the order number was posted.</p>
    <div class="tw"><table class="rt ot"><thead><tr><th style="width:44px">#</th><th style="width:210px">Order ID</th><th>Customer</th><th style="width:96px">Time</th><th style="width:170px">Posted by</th><th style="width:130px">Status</th></tr></thead><tbody>${body}</tbody></table></div>
  </section>`
  return h
}

// ---- Lost Business: what is gone, what can still be saved, and exactly what to do today ----
function lostSection(L, req) {
  const n = (x) => Number(x || 0).toLocaleString('en-IN')
  const plural = (k, one, many) => `${n(k)} ${k === 1 ? one : many}`
  const key = (x) => String(x.customer || '').trim().toLowerCase()
  const known = new Set(LOST_CATS.map((c) => c.key))
  const rows = (L.rows || []).map((x) => ({ ...x, reason: known.has(x.reason) ? x.reason : 'delay', status: x.status === 'lost' ? 'lost' : 'at_risk', metres: Number(x.metres) > 0 ? Number(x.metres) : 0 }))
  const lost = rows.filter((x) => x.status === 'lost'), risk = rows.filter((x) => x.status !== 'lost')
  const cust = (list) => new Set(list.map(key)).size
  const metres = (list) => list.reduce((t, x) => t + x.metres, 0)
  const m = (k) => `${n(k)} m`
  const cat = (r) => LOST_CATS.find((c) => c.key === r)
  const byMetres = (list) => [...list].sort((a, b) => b.metres - a.metres)
  const where = (x) => (x.regionLabel ? `<span class="rgt"><span class="rdot" style="background:${esc(x.regionColor)}"></span>${esc(x.regionLabel)}</span>` : '')
  // reasons ranked by customers hit, so the biggest cause reads first
  const cats = LOST_CATS.map((c, i) => {
    const r = rows.filter((x) => x.reason === c.key), rl = r.filter((x) => x.status === 'lost'), rr = r.filter((x) => x.status !== 'lost')
    return { ...c, i, lost: cust(rl), risk: cust(rr), all: cust(r), mLost: metres(rl), mRisk: metres(rr), read: (L.reasons || []).find((x) => x.reason === c.key) }
  }).sort((a, b) => b.all - a.all || a.i - b.i)

  let h = `<section class="sec"><h2>Lost Business</h2>`
  if (!rows.length) return h + `<div class="nodata">No business was lost or put at risk in this window.</div></section>`

  // 1. the panel: gone on the left, still saveable on the right, then the one thing to do first
  const shown = cats.filter((c) => c.all), total = shown.reduce((t, c) => t + c.all, 0)
  const half = (label, tone, k, unit, line1, line2) => `<div class="lbc"><div class="lbk" style="color:${TONE[tone].mast}">${label}</div>
      <div class="big" style="color:${TONE[tone].mast}">${n(k)}<span>${unit}</span></div><div class="cap">${line1}${line2 ? `<br>${line2}` : ''}</div></div>`
  h += `<div class="oh lb"><div class="lbs">
      ${half('Lost', 'red', cust(lost), cust(lost) === 1 ? 'customer' : 'customers', 'Cancelled or bought from someone else', metres(lost) ? `<b>${m(metres(lost))}</b> of orders gone` : '')}
      ${half('Can still be saved', 'green', cust(risk), cust(risk) === 1 ? 'customer' : 'customers', 'Waiting on us right now', metres(risk) ? `<b>${m(metres(risk))}</b> still in play, act today` : '')}
    </div>
    ${L.headline ? `<div class="lbd"><div class="lbh">Do this first</div><div class="lbt">${md(L.headline)}</div></div>` : ''}
    <div class="age"><div class="ageh">Why we are losing it, by customers</div>
      <table class="agebar" role="presentation"><tr>${shown.map((c) => `<td width="${Math.round((c.all / total) * 100)}%" style="width:${(c.all / total) * 100}%;background:${TONE[c.tone].mast}" bgcolor="${TONE[c.tone].mast}"></td>`).join('')}</tr></table>
      <div class="agek">${shown.map((c) => `<span><i style="background:${TONE[c.tone].mast}"></i>${esc(c.title)}<b>${n(c.all)}</b></span>`).join('')}</div></div>
  </div>`

  // 2. the three moves for today: the biggest saveable orders, then the biggest win-backs
  const top = [...byMetres(risk), ...byMetres(lost)].filter((x, i, a) => a.findIndex((y) => key(y) === key(x)) === i).slice(0, 3)
  const topM = metres(top)
  h += `<div class="rqh">Your ${top.length === 1 ? 'move' : `${top.length} moves`} for today${topM ? `<span class="tot">${m(topM)} on the table</span>` : ''}</div>
    <div class="tm">${top.map((x, i) => `<div class="tmc"><div class="tmt">
      <div class="tmn">${i + 1}</div>
      <div class="tma">${md(x.move)}</div>
      <div class="tmw">${esc(x.customer)}${where(x)}</div>
      ${x.metres ? `<span class="tmg">${x.status === 'lost' ? 'Wins back' : 'Saves'} ${m(x.metres)}</span>` : ''}
      ${x.owner ? `<div class="tmo">Owner: ${esc(x.owner)}</div>` : ''}
    </div></div>`).join('')}</div>`

  // 3. why we lose it: one card per reason, biggest first, each with its fix
  h += `<div class="rqh">Why we are losing it<span>biggest reason first</span></div>
    <div class="lrs">${cats.map((c, i) => {
    const ms = [c.mLost && `${m(c.mLost)} lost`, c.mRisk && `${m(c.mRisk)} can be saved`].filter(Boolean).join(', ')
    const live = c.key === 'followup' && req && req.overdue ? `<div class="lrq">Right now ${plural(req.overdue, 'customer has', 'customers have')} had no answer for over ${req.days} days</div>` : ''
    return `<div class="lrc"><div class="lr" style="border-top-color:${TONE[c.tone].solid}">
      <div class="lrn" style="color:${TONE[c.tone].text}">${esc(c.title)}${i === 0 && c.all ? '<span class="top">Biggest reason</span>' : ''}</div><div class="lrsub">${esc(c.sub)}</div>
      <div class="lrv">${n(c.lost)}<span>lost</span>${n(c.risk)}<span>can be saved</span></div>
      ${ms ? `<div class="lrm">${esc(ms)}</div>` : ''}
      ${c.read ? `<div class="lrp"><div class="lrl">What is going wrong</div>${md(c.read.pattern)}</div><div class="lra"><span class="fx" style="color:${TONE[c.tone].text}">The fix</span>${md(c.read.action)}</div><div class="lro">Owner: ${esc(c.read.owner)}</div>` : c.all ? '' : '<div class="lrp">Nothing lost this way</div>'}
      ${live}
    </div></div>`
  }).join('')}</div>`

  // 4. who to call: saveable first (still winnable), then lost; biggest order first
  let body = '', i = 0
  for (const [list, t, label, sub] of [[risk, 'amber', 'Can still be saved, call today', 'waiting on us'], [lost, 'red', 'Lost, win them back', 'gone this time']]) {
    if (!list.length) continue
    body += `<tr class="grp g-${t}"><td colspan="5">${esc(label)}<span>${plural(cust(list), 'customer', 'customers')} ${esc(sub)}</span></td></tr>`
    body += byMetres(list).map((x) => {
      const c = cat(x.reason), saved = x.status !== 'lost'
      const gain = x.metres ? `<span class="gain" style="color:${TONE[saved ? 'green' : 'red'].text};background:${TONE[saved ? 'green' : 'red'].tint}">${saved ? 'Saves' : 'Wins back'} ${m(x.metres)}</span>` : ''
      return `<tr><td class="ono">${++i}</td><td class="acc">${esc(x.customer)}${where(x)}</td><td class="pc">${pill(c.tone, c.title)}</td><td class="tx">${x.quote ? `<span class="qt1">“${esc(String(x.quote).replace(/^["“”']+|["“”']+$/g, ''))}”</span>` : ''}<span class="wh">${md(x.what)}</span></td><td class="mv">${md(x.move)}${gain ? `<br>${gain}` : ''}${x.owner ? `<span class="own">Owner: ${esc(x.owner)}</span>` : ''}</td></tr>`
    }).join('')
  }
  h += `<div class="rqh">Who to call<span>${plural(cust(rows), 'customer', 'customers')}</span></div>
    <div class="tw"><table class="rt lt"><thead><tr><th style="width:44px">#</th><th style="width:190px">Customer</th><th style="width:140px">Why</th><th>What they said</th><th style="width:300px">What to do</th></tr></thead><tbody>${body}</tbody></table></div>`
  return h + `</section>`
}

// ---- Open Requests: who is waiting (up to 15 days) and who was closed today ----
function requestsSection(r) {
  const n = (x) => Number(x || 0).toLocaleString('en-IN')
  const plural = (k, one, many) => `${n(k)} ${k === 1 ? one : many}`
  const IST = (ms, o) => new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', ...o }).replace(/(am|pm)/i, (x) => x.toLowerCase())
  const day = (ms) => IST(ms, { day: '2-digit', month: 'short' }), time = (ms) => IST(ms, { hour: '2-digit', minute: '2-digit', hour12: true })
  const age = (d) => (d < 1 ? 'Today' : plural(d, 'day', 'days'))
  const tone = (x) => (x.overdue ? 'red' : x.ageDays >= 1 ? 'amber' : 'grey')
  const stat = (v, l, sub) => `<div class="st"><div class="sv">${v}</div><div class="sl">${esc(l)}${sub ? `<br>${esc(sub)}` : ''}</div></div>`
  const open = r.open, fresh = open.filter((x) => !x.overdue)

  // age bar: oldest on the left, one colour per bucket, so the overdue share reads first
  const buckets = [
    { label: `Over ${r.days} days`, n: r.overdue, c: TONE.red.mast },
    { label: '2 to 3 days', n: fresh.filter((x) => x.ageDays >= 2).length, c: TONE.amber.mast },
    { label: '1 day', n: fresh.filter((x) => x.ageDays === 1).length, c: '#c9a35b' },
    { label: 'Today', n: fresh.filter((x) => x.ageDays < 1).length, c: TONE.grey.mast },
  ].filter((b) => b.n)
  const ageBar = open.length ? `<div class="age"><div class="ageh">How long they have been waiting</div>
      <table class="agebar" role="presentation"><tr>${buckets.map((b) => `<td width="${Math.round((b.n / open.length) * 100)}%" style="width:${(b.n / open.length) * 100}%;background:${b.c}" bgcolor="${b.c}"></td>`).join('')}</tr></table>
      <div class="agek">${buckets.map((b) => `<span><i style="background:${b.c}"></i>${esc(b.label)}<b>${n(b.n)}</b></span>`).join('')}</div></div>` : ''

  let h = `<section class="sec">
    <h2>Open Requests</h2>
    <div class="oh rq">
      <div class="ohl"><div class="eyb">Still open</div><div class="big">${n(open.length)}</div>
        <div class="cap">${plural(open.length, 'customer', 'customers')} waiting${r.overdue ? `<br><b>${n(r.overdue)} overdue</b>, waiting over ${r.days} days` : ''}</div></div>
      <div class="ohr">${stat(n(r.requested), `New requests, last ${r.days} days`, 'customers who asked')}${stat(n(r.closedToday.length), 'Closed today', r.closedToday.length ? `${n(r.closedTodayRecent)} from the last ${r.days} days, ${n(r.closedTodayOlder)} older` : 'customers')}</div>
      ${ageBar}
    </div>`

  // who is waiting: overdue first, then the last 4 days; oldest first inside each
  h += `<div class="rqh">Waiting for a document number<span>${plural(open.length, 'customer', 'customers')}</span></div>`
  if (!open.length) {
    h += `<div class="nodata">Nobody is waiting. Every request from the last ${r.lookback} days has a document number.</div>`
  } else {
    let body = ''
    const groups = [[open.filter((x) => x.overdue), 'red', `Overdue, waiting over ${r.days} days`], [fresh, 'amber', `From the last ${r.days} days`]]
    for (const [rows, t, label] of groups) {
      if (!rows.length) continue
      body += `<tr class="grp g-${t}"><td colspan="5">${esc(label)}<span>${plural(rows.length, 'customer', 'customers')}</span></td></tr>`
      body += rows.map((x) => `<tr><td class="ono">${open.indexOf(x) + 1}</td><td class="acc">${esc(x.customer)}</td><td class="otm">${esc(day(x.since))}<span class="dt">${esc(time(x.since))}</span></td><td class="age">${pill(tone(x), age(x.ageDays))}</td><td class="tx">${esc(x.text.length > 160 ? x.text.slice(0, 157) + '…' : x.text)}${x.asks > 1 ? `<span class="ask">Asked ${x.asks} times, last on ${esc(day(x.last))} at ${esc(time(x.last))}</span>` : ''}</td></tr>`).join('')
    }
    h += `<div class="tw"><table class="rt qt"><thead><tr><th style="width:44px">#</th><th style="width:220px">Customer</th><th style="width:120px">Waiting since</th><th style="width:96px">Open for</th><th>Request, first message verbatim</th></tr></thead><tbody>${body}</tbody></table></div>`
  }

  // who was closed today
  const ct = r.closedToday
  h += `<div class="rqh">Closed today<span>${plural(ct.length, 'customer', 'customers')}</span></div>`
  h += ct.length
    ? `<div class="tw"><table class="rt qt ct"><thead><tr><th style="width:44px">#</th><th style="width:220px">Customer</th><th style="width:120px">Time</th><th style="width:210px">Document number</th><th>Request was</th></tr></thead><tbody>${ct.map((x, i) => `<tr><td class="ono">${i + 1}</td><td class="acc">${esc(x.customer)}</td><td class="otm">${esc(time(x.ts))}</td><td class="oidc"><span class="oid">${esc(x.id)}</span>${x.more ? ` <span class="nw" style="color:${T.muted};font-size:13px">+${x.more} more</span>` : ''}</td><td class="pc">${x.kind === 'recent' ? pill('green', `From the last ${r.days} days`) : pill('grey', 'Older')}</td></tr>`).join('')}</tbody></table></div>`
    : `<div class="nodata">No document numbers posted today yet.</div>`
  return h + `</section>`
}

// "a · b · c" / "a | b | c" → separate items (same text, no glued separators)
const items = (s, sep) => String(s ?? '').split(sep).map((x) => x.trim()).filter(Boolean)

function buildBody(d) {
  const groups = d.groups || []
  const hasAI = !!d.ai

  // ---- chart datasets ----
  const topGroups = [...groups].sort((a, b) => b.msgs - a.msgs).slice(0, 15)
  const byAcct = topGroups.length
    ? barChart(topGroups.map((g) => ({ label: g.group, value: g.msgs, color: g.regionColor || pillColor(g.statusCls) })), 'Messages' + (d.windowShort ? ' (' + d.windowShort + ')' : ''))
    : null
  let escChart = null
  if (hasAI && (d.escalationCounts || []).length) {
    const rows = d.escalationCounts.map((x) => ({ ...x, meta: ESC_MIX[x.category] })).filter((x) => x.meta).sort((a, b) => b.count - a.count)
    if (rows.length) escChart = barChart(rows.map((r) => ({ label: r.meta.label, value: r.count, color: TONE[r.meta.tone].solid })), 'Customers affected')
  }
  let oppChart = null
  if (hasAI && (d.opportunityCounts || []).length) {
    const rows = d.opportunityCounts.map((x) => ({ label: OPP_MIX[x.category], count: x.count })).filter((x) => x.label).sort((a, b) => b.count - a.count)
    if (rows.length) oppChart = barChart(rows.map((r) => ({ label: r.label, value: r.count, color: TONE.green.solid })), 'Customers with opportunity')
  }

  // ---- masthead: title, subtitle, tag line, KPIs ----
  let h = `<div class="sheet"><header class="mast">
  <div class="brand"><span>Sonar</span> WhatsApp intelligence</div>
  <h1>${esc(d.title)}</h1>
  <div class="sub">${items(d.subtitle, ' · ').map((x) => `<span>${esc(x)}</span>`).join('')}</div>
  <div class="tags">${items(d.tagLine, '|').map((x) => `<span class="tag">${esc(x)}</span>`).join('')}</div>`
  if (d.kpis?.length) {
    h += `<div class="kpis">${d.kpis.map((k) =>
      `<div class="kpi k-${KPI_TONE[k.cls] || 'none'}"><div class="v">${esc(k.value)}</div><div class="l">${esc(k.label)}</div></div>`).join('')}</div>`
  }
  h += `</header>
<main class="body">`

  // ---- Lost Business: first thing read, it is where money leaves ----
  if (hasAI && d.lost) h += `<div class="lbtop">${lostSection(d.lost, d.requests)}</div>`

  // ---- banner ----
  if (hasAI && d.banner?.length) {
    h += `<div class="banner">${d.banner.slice(0, 3).map((b) => {
      const tone = BANNER_TONE[b.tone] || 'red'
      return `<div class="bcell"><div class="b g-${tone} r-${tone}"><span class="bl h-${tone}">${esc(b.label)}</span>${md(b.text)}</div></div>`
    }).join('')}</div>`
  } else {
    h += `<div class="ainote"><b>This is the free metrics view.</b> Click <b>✨ Generate AI report</b> for the full analysis — escalations by category, opportunities to win, and recommendations.</div>`
  }

  // ---- Orders Processed (the showcase) ----
  if (d.orders) h += ordersSection(d.orders, groups)

  // ---- Open Requests ----
  if (d.requests) h += requestsSection(d.requests)

  // ---- Regions at a glance ----
  const regions = d.regions || []
  if (regions.length > 1) {
    const total = regions.reduce((n, r) => n + (r.customers || 0), 0) || 1
    const cards = regions.map((r) => {
      const cust = r.customers || 0
      const pct = Math.round((cust / total) * 100)
      const pills = hasAI
        ? `<div class="rgp">${pill(r.escalations ? 'red' : 'grey', `${r.escalations} escalation${r.escalations === 1 ? '' : 's'}`)}${pill(r.opportunities ? 'green' : 'grey', `${r.opportunities} opportunit${r.opportunities === 1 ? 'y' : 'ies'}`)}</div>`
        : ''
      return `<div class="rgc"><div class="rg" style="border-top-color:${esc(r.color)}">
        <div class="rn"><span class="rdot" style="background:${esc(r.color)}"></span>${esc(r.label)}</div>
        <div class="rv">${esc(cust.toLocaleString('en-IN'))}<span>${cust === 1 ? 'customer' : 'customers'}</span></div>
        <div class="rgm">${pct}% of customers handled · ${r.msgs.toLocaleString('en-IN')} messages</div>
        <div class="share"><div style="width:${Math.max(1, pct)}%;background:${esc(r.color)}"></div></div>
        ${pills}${r.summary ? `<div class="rgs1">${md(r.summary)}</div>` : ''}
      </div></div>`
    }).join('')
    h += `<section class="sec">
    <h2>Regions at a Glance</h2>
    <p class="note">Unique customers handled per sales region: each group counts once if the customer posted in this window, however many messages it sent. ${hasAI ? 'With escalations and opportunities (customers) and the key read for each region.' : 'Message volume is shown for context.'} Region comes from the group-name prefix (AP1, AP2, AP, RY, TG; everything else is Hyderabad).</p>
    <div class="rgs">${cards}</div>
  </section>`
  }

  // ---- Activity by Account + Escalations by Category ----
  h += `<div class="row">
  <section class="col ${escChart ? 'w8' : 'w12'}"><div class="sec">
    <h2>Activity by Customer (messages${d.windowShort ? ', ' + esc(d.windowShort) : ''})</h2>
    <p class="note">${esc(d.byAccountNote || 'Top 15 groups by message volume this window.')}${(d.regions || []).length ? ' Bar colour = region (see Regions at a Glance).' : ''}</p>
    ${byAcct || '<div class="nodata">No data.</div>'}
  </div></section>`
  if (escChart) {
    h += `<section class="col w4"><div class="sec">
    <h2>Escalations by Category (customers affected)</h2>
    <p class="note">The four escalation buckets.</p>
    ${escChart}
  </div></section>`
  }
  h += `</div>`

  // ---- Key Escalations table (4 categories) ----
  if (hasAI && (d.escalations || []).length) {
    // Any row with an unrecognised category falls into "other" — never dropped.
    const escKeys = new Set(ESC_CATS.map((c) => c.key))
    const escRows = d.escalations.map((e) => (escKeys.has(e.category) ? e : { ...e, category: 'other' }))
    let body = ''
    for (const cat of ESC_CATS) {
      const rows = escRows.filter((e) => e.category === cat.key)
      if (!rows.length) continue
      body += `<tr class="catrow"><td colspan="3" class="r-${cat.tone}">${esc(cat.title)}</td></tr>`
      body += rows.map((e) => `<tr><td class="pc">${pill(sevTone(e.severity), e.severity)}</td><td class="acc">${esc(e.account)}${(e.regionLabel ? `<span class="rgt"><span class="rdot" style="background:${esc(e.regionColor)}"></span>${esc(e.regionLabel)}</span>` : '')}</td><td class="tx">${md(e.issue)}</td></tr>`).join('')
    }
    h += `<section class="sec">
    <h2>Key Escalations / Open Items — by Category</h2>
    <p class="note">Four parts: Stock missing · Dispatch · Quality · All other. Quotes verbatim (Hindi context translated).</p>
    <div class="tw"><table class="rt"><thead><tr><th style="width:96px">Severity</th><th style="width:220px">Customer</th><th>Issue (verbatim)</th></tr></thead><tbody>${body}</tbody></table></div>
  </section>`
  }

  // ---- Opportunities table (5 categories) + chart ----
  if (hasAI && (d.opportunities || []).length) {
    // Unrecognised category -> "convert" bucket, so no opportunity is ever dropped.
    const oppKeys = new Set(OPP_CATS.map((c) => c.key))
    const oppRows = d.opportunities.map((o) => (oppKeys.has(o.category) ? o : { ...o, category: 'convert' }))
    let body = ''
    for (const cat of OPP_CATS) {
      const rows = oppRows.filter((o) => o.category === cat.key)
      if (!rows.length) continue
      body += `<tr class="catrow"><td colspan="3" class="r-green">${esc(cat.title)}</td></tr>`
      body += rows.map((o) => `<tr><td class="pc">${pill('green', o.value)}</td><td class="acc">${esc(o.account)}${(o.regionLabel ? `<span class="rgt"><span class="rdot" style="background:${esc(o.regionColor)}"></span>${esc(o.regionLabel)}</span>` : '')}</td><td class="tx">${md(o.signal)}</td></tr>`).join('')
    }
    h += `<div class="row">
  <section class="col ${oppChart ? 'w8' : 'w12'}"><div class="sec">
    <h2>Opportunities to Win — by Category</h2>
    <p class="note">Winnable demand surfacing in chat. Inferential — an enquiry is not a booked order; convert &amp; confirm against ERP. Quotes verbatim.</p>
    <div class="tw"><table class="rt"><thead><tr><th style="width:96px">Value</th><th style="width:200px">Customer</th><th>Signal (verbatim)</th></tr></thead><tbody>${body}</tbody></table></div>
  </div></section>`
    if (oppChart) {
      h += `<section class="col w4"><div class="sec">
    <h2>Opportunities by Category (customers)</h2>
    <p class="note">Where winnable demand is concentrated this window.</p>
    ${oppChart}
  </div></section>`
    }
    h += `</div>`
  }

  // ---- All Groups table ----
  if (groups.length) {
    h += `<section class="sec">
    <h2>All Groups by Region — Status &amp; Key Concern${d.windowShort ? ' (' + esc(d.windowShort) + ')' : ''}</h2>
    <div class="tw"><table class="rt"><thead><tr><th>Group</th><th style="width:70px">Msgs</th><th style="width:190px">Status</th><th>Key concern / opportunity this window</th></tr></thead>
    <tbody>${groups.map((g, i) => {
      const tone = PILL_TONE[g.statusCls] || 'grey'
      let head = ''
      if (g.regionLabel && (i === 0 || groups[i - 1].region !== g.region)) {
        const same = groups.filter((x) => x.region === g.region)
        const n = same.reduce((t, x) => t + x.msgs, 0)
        const c = same.filter((x) => x.customer).length
        const who = g.region === 'direct' ? `${same.length} chat${same.length === 1 ? '' : 's'}` : `${c} customer${c === 1 ? '' : 's'} handled`
        head = `<tr class="catrow"><td colspan="4" style="border-left-color:${esc(g.regionColor)}">${esc(g.regionLabel)} · ${who} · ${n.toLocaleString('en-IN')} messages</td></tr>`
      }
      return head + `<tr><td class="nm">${esc(g.group)}</td><td class="msgs">${esc(String(g.msgs))}</td><td class="pc">${pill(tone, g.statusLabel || 'Active')}</td><td class="tx">${g.concern ? md(g.concern) : '—'}</td></tr>`
    }).join('')}</tbody></table></div>
  </section>`
  }

  // ---- Recommended Actions (3 columns) ----
  if (hasAI && ((d.actionsFix || []).length || (d.actionsWin || []).length || (d.actionsStructural || []).length)) {
    const col = (tone, title, list) => `<div class="rcol"><div class="rbox" style="border-top-color:${TONE[tone].solid}"><h3 class="h-${tone}">${esc(title)}</h3><ol>${(list || []).map((a) => `<li>${md(a)}</li>`).join('')}</ol></div></div>`
    h += `<section class="sec">
    <h2>Recommended Actions</h2>
    <div class="recos">
      ${col('red', 'Fix / protect (immediate)', d.actionsFix)}
      ${col('green', 'Win now', d.actionsWin)}
      ${col('blue', 'Structural (30–90 days)', d.actionsStructural)}
    </div>
  </section>`
  }

  h += `<footer class="foot">${esc(d.footerNote)}</footer>
</main></div>`
  return h
}

function renderReport(d) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta http-equiv="X-UA-Compatible" content="IE=edge"><title>${esc(d.title)}</title><meta name="description" content="${esc(d.subtitle)}"><style>${CSS}</style></head><body>${buildBody(d)}</body></html>`
}

module.exports = { renderReport, TONE }
