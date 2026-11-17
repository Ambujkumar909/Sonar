// =============================================================
//  Sonar — one-time cleanup: replace "@<privacy id>" mentions in
//  already-captured messages (DB + logs/*.txt) with the phone number.
//  New messages are fixed on arrival (sessionManager.resolveMentions).
//  Run inside the app container:
//    docker exec -i sonar-app-1 node - < scripts/fix-mentions.js
//  Preview first, nothing written:  add  -e DRY=1  to docker exec.
//  Safe to re-run: only mentions with a known phone number change.
// =============================================================
const fs = require('fs')
const path = require('path')
const store = require(path.resolve('src/store'))
const { LOG_DIR } = require(path.resolve('src/config'))

const DRY = !!process.env.DRY
const RX = /@(\d{6,})/g
const swap = (map) => (text) => String(text).replace(RX, (m, d) => (map.get(d) ? '@' + map.get(d) : m))

async function main() {
  const { pool } = store
  const rows = (await pool.query(`
    SELECT session_id, substring(id from 'lid-mapping-(\\d+)_reverse') lid, trim(both '"' from value::text) phone
      FROM wa_auth WHERE id LIKE 'lid-mapping-%\\_reverse'
    UNION ALL SELECT session_id, lid, phone FROM lidmap`)).rows
  const bySession = new Map(), all = new Map()
  for (const r of rows) {
    if (!r.lid || !/^\d{6,}$/.test(r.phone || '')) continue
    if (!bySession.has(r.session_id)) bySession.set(r.session_id, new Map())
    bySession.get(r.session_id).set(r.lid, r.phone)
    all.set(r.lid, r.phone)
  }

  let msgs = 0, chats = 0
  const hit = `~ '@[0-9]{6,}'`
  for (const m of (await pool.query(`SELECT session_id, chat_jid, msg_id, text, quoted_text FROM messages WHERE text ${hit} OR quoted_text ${hit}`)).rows) {
    const f = swap(bySession.get(m.session_id) || new Map())
    const text = m.text == null ? m.text : f(m.text), quoted = m.quoted_text == null ? m.quoted_text : f(m.quoted_text)
    if (text === m.text && quoted === m.quoted_text) continue
    if (DRY && msgs < 5) console.log(`  ${m.text}\n→ ${text}`)
    if (!DRY) await pool.query(`UPDATE messages SET text=$4, quoted_text=$5 WHERE session_id=$1 AND chat_jid=$2 AND msg_id=$3`, [m.session_id, m.chat_jid, m.msg_id, text, quoted])
    msgs++
  }
  for (const c of (await pool.query(`SELECT session_id, jid, last_text FROM chats WHERE last_text ${hit}`)).rows) {
    const t = swap(bySession.get(c.session_id) || new Map())(c.last_text)
    if (t === c.last_text) continue
    if (!DRY) await pool.query(`UPDATE chats SET last_text=$3 WHERE session_id=$1 AND jid=$2`, [c.session_id, c.jid, t])
    chats++
  }

  // .txt archives don't record the session, so use every known mapping.
  let files = 0, lines = 0
  const f = swap(all)
  for (const name of fs.existsSync(LOG_DIR) ? fs.readdirSync(LOG_DIR) : []) {
    if (!name.endsWith('.txt')) continue
    const file = path.join(LOG_DIR, name)
    const before = fs.readFileSync(file, 'utf8')
    if (!RX.test(before)) continue
    RX.lastIndex = 0
    const parts = before.split('\n'), after = parts.map(f)
    const changed = after.filter((l, i) => l !== parts[i]).length
    if (!changed) continue
    if (!DRY) fs.writeFileSync(file, after.join('\n'))
    files++; lines += changed
  }
  console.log(`${DRY ? '[dry run, nothing written] ' : ''}mappings: ${all.size}  messages fixed: ${msgs}  chat previews fixed: ${chats}  log files: ${files} (${lines} lines)`)
  await pool.end()
}

main().catch((e) => { console.error(e); process.exit(1) })
