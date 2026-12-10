// =============================================================
//  Sonar — "WhatsApp capture is down / back" alert emails.
//  Outlook-safe: tables + inline styles only (same look as the report email).
// =============================================================
const cfg = require('./config')
const mailer = require('./mailer')

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const IST = (ms) => new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).replace(/\b(am|pm)\b/i, (x) => x.toUpperCase()) + ' IST'
function duration(ms) {
  const m = Math.max(1, Math.round(ms / 60000))
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60), r = m % 60
  if (h < 48) return `${h} h${r ? ` ${r} min` : ''}`
  return `${Math.floor(h / 24)} days ${h % 24} h`
}
const NEEDS_SCAN = new Set(['qr', 'reauth'])
const FONT = "'Segoe UI',-apple-system,BlinkMacSystemFont,'Helvetica Neue',Arial,sans-serif"

// kind: 'down' | 'still' | 'up'.  info: { name, phone, status, since, now, lastReason, attempts }
function build(kind, info) {
  const down = kind !== 'up'
  const scan = down && NEEDS_SCAN.has(info.status)
  const name = info.name || 'WhatsApp session'
  const span = duration(info.now - info.since)
  const subject = kind === 'up' ? `✓ Sonar: WhatsApp capture is back — ${name} (was down ${span})`
    : kind === 'still' ? `⚠ Sonar: WhatsApp capture still down (${span}) — ${name}`
    : `⚠ Sonar: WhatsApp capture is down — ${name}`
  const head = kind === 'up' ? 'WhatsApp capture is back' : kind === 'still' ? 'WhatsApp capture is still down' : 'WhatsApp capture is down'
  const ink = down ? '#b42318' : '#1e7f4f', tint = down ? '#fdecea' : '#e6f4ec'
  const what = kind === 'up'
    ? `Sonar is connected and capturing messages again. Messages sent while it was down (${esc(IST(info.since))} → ${esc(IST(info.now))}) may be missing from Sonar and from reports for that period.`
    : scan
      ? 'WhatsApp has unlinked this device. <b>A re-scan is needed:</b> open Sonar ▸ Sessions and scan the QR code from the phone (WhatsApp ▸ Linked devices). If no QR is showing, press Restart on the session first. No messages are captured until then.'
      : 'Sonar is retrying automatically and no messages are being captured right now. If this email repeats, the connection needs a look.'
  const rows = [
    ['Session', esc(name) + (info.phone ? ` · ${esc(info.phone)}` : '')],
    [down ? 'Down since' : 'Was down', down ? esc(IST(info.since)) : `${esc(IST(info.since))} → ${esc(IST(info.now))}`],
    [down ? 'Down for' : 'Downtime', esc(span)],
    ...(down ? [['Last error', esc(info.lastReason || info.status || '—')], ['Reconnect attempts', esc(String(info.attempts || 0))]] : []),
  ]
  const p = (t, extra = '') => `<p style="margin:0;font-family:${FONT};font-size:15px;line-height:23px;color:#3d4a55;${extra}">${t}</p>`
  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#e8ecee">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#e8ecee" style="background:#e8ecee"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#fcfdfd">
  <tr><td bgcolor="#0c2330" style="background:#0c2330;padding:24px 28px">
    <div style="font-family:${FONT};font-size:13px;line-height:18px;font-weight:600;color:#a9bcc6"><span style="color:#5fb7c0">Sonar</span> WhatsApp intelligence</div>
    <div style="font-family:${FONT};font-size:24px;line-height:30px;font-weight:600;color:#f7fafb;padding-top:12px">${down ? '⚠' : '✓'} ${esc(head)}</div>
  </td></tr>
  <tr><td style="padding:24px 28px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${tint}" style="background:${tint};border-left:4px solid ${ink};padding:14px 16px">${p(what, `color:${ink === '#b42318' ? '#8a1c13' : '#145c38'}`)}</td></tr></table></td></tr>
  <tr><td style="padding:12px 28px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    ${rows.map(([k, v]) => `<tr><td width="38%" valign="top" style="font-family:${FONT};font-size:14px;line-height:21px;color:#66727d;padding:9px 12px 9px 0;border-bottom:1px solid #edf0f2">${k}</td><td valign="top" style="font-family:${FONT};font-size:14px;line-height:21px;color:#14202a;padding:9px 0;border-bottom:1px solid #edf0f2">${v}</td></tr>`).join('')}
  </table></td></tr>
  <tr><td style="padding:16px 28px 24px"><div style="border-top:1px solid #e3e7ea;padding-top:14px;font-family:${FONT};font-size:12px;line-height:18px;color:#8d97a0">Automated alert from Sonar. ${down ? `You'll get one more email when capture is back${kind === 'down' ? ', and a reminder every 6 hours while it stays down' : ''}.` : 'No action needed.'}</div></td></tr>
</table></td></tr></table></body></html>`
  const plain = (h) => h.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
  const text = `${head}\n\n${plain(what)}\n\n${rows.map(([k, v]) => `${k}: ${plain(v)}`).join('\n')}`
  return { subject, html, text }
}

async function send(kind, info) {
  if (!cfg.ALERT.emails.length) return { skipped: 'no ALERT_EMAILS' }
  if (!mailer.isConfigured()) throw new Error('SMTP is not configured')
  const m = build(kind, info)
  await mailer.send({ to: cfg.ALERT.emails, ...m })
  return { sent: cfg.ALERT.emails.length, subject: m.subject }
}

module.exports = { build, send, duration }
