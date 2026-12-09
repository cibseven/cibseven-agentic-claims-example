/*
 * The agent's path, in two views. Steps: every tool the agent chose, its answers while it waited, the people's steps in
 * between, the file note and the letter at the end; every step is a button, the open step shows what the agent
 * received, what it chose and why, what else it could choose, what was locked while something ran, and on request the
 * last message to the model with its answer; a strip shows the AI working against waiting for people. Choices: a table
 * of every model call against the tools it was offered (what each tool does, who it waits for), the rounds as bands,
 * the people's steps tinted, the result of every row, and a line through what the agent chose.
 */
import { ANSWER, TOOLS, agentLog, customerResult, decisionPath, photoKind } from './model.js'
import { t } from './i18n.js'
import { applyStyles, clock, dur, esc, glyph, ic, secs } from './ui.js'

/** A tool (or ANSWER) by its label; an unknown tool by its name. */
export const toolLabel = (name) => (TOOLS.includes(name) || name === ANSWER ? t(`tool_${name}`) : name)
const label = toolLabel
const ms = (iso) => new Date(iso).getTime()

/** A photo variable in words, after the kind of its file: photo2 → "overview photo"; of unknown kind "photo 2". */
function photoWord(name, d) {
  const file = d?.files?.[name]
  const kind = file ? photoKind(file.filename) : 'photo'
  return kind === 'photo' ? t('ps_photo', { n: name.replace('photo', '') }) : t(`ps_${kind}`)
}

/**
 * Model texts without technical names: "(checkPhotos)" goes, a tool name becomes its label; with the case d, a photo
 * variable becomes what the photo shows ("photo2" → "overview photo", "(photo2)" after its name goes).
 */
export function plain(text, d = null) {
  let s = String(text ?? '')
    .replace(/\s*\((checkPhotos|requestPhotos|decideCase|completeScope)\)/g, '')
    .replace(/\b(checkPhotos|requestPhotos|decideCase|completeScope)\b/g, (n) => `«${label(n)}»`)
  if (d) s = s.replace(/\s*\((photo\d+)\)/g, '').replace(/\b(photo\d+)\b/g, (n) => photoWord(n, d))
  return s
}

/** Why the agent chose a tool, in its own words. */
function why(tool, d) {
  if (tool.name === 'completeScope') return t('complete_why')
  return plain(tool.args?.reason || tool.args?.customerMessage || tool.args?.recommendation || '', d)
}

export const decisionWord = (x) => (x === 'settle' ? t('decide_settle') : x === 'review' ? t('decide_review') : '—')

/** What came of "Request photos" (customerResult), in the words of both views and the agent's panel. */
const CUSTOMER_TEXT = { photo: 'flow_customer_sent', deadline: 'flow_customer_deadline', noFile: 'flow_customer_none', unclear: 'flow_customer_ended' }
export const customerText = (kind) => t(CUSTOMER_TEXT[kind] || CUSTOMER_TEXT.unclear)

/**
 * The steps of the path, and how long the AI worked and the people were waited for. Every tool a model call chose is a
 * step of its own; an answer without a tool while something runs goes with the agent's newest step (or is a step of
 * its own when there is none yet); the last answer after the agent finished is its file note.
 */
export function pathItems(d, nowMs = Date.now()) {
  const items = []
  let ai = d.agentCalls.reduce((s, c) => s + (c.durationMs || 0), 0)
  let people = 0
  const resultsOf = (id) => d.results.filter((r) => r.activityId === id)
  // A person's step in the history, by tool and number: its time is when it ended, or since when it waits
  const stepOf = (id, n) => d.activities.filter((a) => a.activityId === id).sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)))[n] || null
  const timeOf = (step) => step?.endTime || step?.startTime || null
  const count = { requestPhotos: 0, decideCase: 0 }
  const end = d.end ? ms(d.end) : nowMs
  const chosen = d.agentCalls.filter((c) => c.tools.length)
  // The agent is done when its subprocess ended or it chose "Finish": its last plain answer is then the file note
  const finished = !!d.end || d.activities.some((a) => a.activityId === 'claimAgent' && a.endTime) ||
    chosen.some((c) => c.tools.some((x) => x.name === 'completeScope'))
  let newest = null
  d.agentCalls.forEach((c, i) => {
    if (!c.tools.length) {
      const text = plain(c.answer, d)
      if (!text.trim()) return
      const note = finished && i === d.agentCalls.length - 1
      if (newest && !note) { newest.waiting.push(text); newest.ms += c.durationMs || 0; return }
      items.push({ kind: 'a', icon: ANSWER, title: t(note ? 'ls_note' : 'tool_answer'), text, call: c, tool: null, waiting: [], ms: c.durationMs || 0 })
      return
    }
    // The chosen activity runs until the turn that gets its result: the next turn with a choice
    const next = chosen[chosen.indexOf(c) + 1]
    const runMs = Math.max(0, (next ? ms(next.time) - (next.durationMs || 0) : end) - ms(c.time))
    let thought = c.durationMs || 0
    if (c.tools.some((x) => x.name === 'checkPhotos')) ai += runMs
    c.tools.forEach((tool) => {
      if (tool.name === 'completeScope') return
      // the model's time once per call, on its first step
      newest = { kind: 'a', icon: tool.name, title: label(tool.name), text: why(tool, d), call: c, tool, waiting: [], ms: thought + (tool.name === 'checkPhotos' ? runMs : 0) }
      thought = 0
      items.push(newest)
      if (tool.name === 'requestPhotos') {
        const time = timeOf(stepOf('requestPhotos', count.requestPhotos))
        const r = resultsOf('requestPhotos')[count.requestPhotos++]
        people += runMs
        if (!r) items.push({ kind: 'h', wait: true, icon: 'person', title: t('st_wait_photo'), ms: runMs, time })
        else items.push({ kind: 'h', icon: 'person', ms: runMs, time, title: t(CUSTOMER_TEXT[customerResult(r.values?.receivedPhoto, r.endedAt)]) })
      }
      if (tool.name === 'decideCase') {
        const time = timeOf(stepOf('decideCase', count.decideCase))
        const r = resultsOf('decideCase')[count.decideCase++]
        people += runMs
        items.push(r
          ? { kind: 'h', icon: 'person', title: t('flow_decided', { d: decisionWord(r.values?.decision) }), answer: r.values?.justification || '', ms: runMs, time }
          : { kind: 'h', wait: true, icon: 'person', title: t('flow_handler_wait'), ms: runMs, time })
      }
    })
  })
  // Not a tool: the process model passes the claim to the claims handler after the agent ended without a decision
  d.activities.filter((a) => a.activityId === 'decideCaseAfterAgent').forEach((a) => {
    const wait = Math.max(0, (a.endTime ? ms(a.endTime) : nowMs) - ms(a.startTime))
    people += wait
    items.push(a.endTime
      ? { kind: 'h', icon: 'person', title: t('flow_decided', { d: decisionWord(d.vars.decision) }), answer: d.vars.justification || '', ms: wait, time: a.endTime }
      : { kind: 'h', wait: true, icon: 'person', title: t('flow_after_agent'), ms: wait, time: a.startTime })
  })
  if (d.vars.customerLetter) {
    const byAi = d.vars.customerLetterByAi === true || d.vars.customerLetterByAi === 'true'
    const time = timeOf(d.activities.filter((a) => a.activityId === 'writeCustomerLetter').at(-1)) || d.end || null
    items.push({ kind: 'letter', icon: 'letter', title: t('flow_letter'), letter: d.vars.customerLetter, byAi, time })
  }
  return { items, ai, people }
}

const RESULT_KEYS = ['photosReal', 'missingViews', 'licensePlate', 'photoFinding', 'forensicsFinding', 'receivedPhoto', 'decision', 'justification']

function resultValue(k, x, d) {
  const s = String(x ?? '')
  if (k === 'missingViews') return s.trim() ? s : t('r_none')
  if (k === 'decision') return decisionWord(s)
  if (k === 'photosReal') return t(s === 'false' ? 'r_no' : 'r_yes')
  return plain(s, d)
}

/** What the agent had in front of it for this turn: the results finished since its last turn. */
function gotHtml(call, d) {
  const done = call.finishedSinceLastTurn || []
  if (!done.length) return `<div class="k-why">${esc(t('pane_case'))}</div>`
  return done.map((f) => {
    const r = f.results || {}
    const rows = RESULT_KEYS.filter((k) => r[k] != null && String(r[k]) !== '')
      .map((k) => `<li><span>${esc(t(`r_${k}`))}</span> ${esc(resultValue(k, r[k], d))}</li>`).join('')
    return `<div class="k-res"><b>${esc(label(f.activityId))}</b>${rows ? `<ul>${rows}</ul>` : ''}</div>`
  }).join('')
}

function paneHtml(it, state, d) {
  const kv = (rows) => `<div class="k-kv">${rows.filter((r) => r[1]).map((r) => `<div>${esc(r[0])}</div><div>${r[1]}</div>`).join('')}</div>`
  if (it.kind === 'a') {
    const c = it.call
    const chosen = c.tools.map((x) => x.name)
    const others = (c.offered || []).filter((n) => !chosen.includes(n) && n !== 'completeScope' && !(c.blocked || []).includes(n))
    const locked = (c.blocked || []).filter((n) => !chosen.includes(n))
    // the other tools the same model call chose (each is a step of its own)
    const also = c.tools.filter((x) => x !== it.tool).map((x) => x.name)
    const raw = c.tools.map((x) => `${x.name} ${JSON.stringify(x.args)}`).join('\n') || c.answer
    return `<div class="k-pane-h"><b>${esc(it.title)}</b><span>${esc(clock(c.time))} · ${esc(t('pane_think', { t: dur(c.durationMs) }))}` +
      `${c.tokens ? ` · ${esc(c.tokens >= 1000 ? t('pane_tokens', { n: (c.tokens / 1000).toFixed(1) }) : t('pane_tokens_n', { n: c.tokens }))}` : ''}</span></div>` +
      kv([
        [t('pane_got'), gotHtml(c, d)],
        [t('pane_chose'), `<b>${esc(it.tool ? it.title : label(ANSWER))}</b>${it.text ? ` — ${esc(it.text)}` : ''}`],
        [t('pane_also'), also.map((n) => `<span class="k-tool">${esc(label(n))}</span>`).join(' ')],
        [t('pane_meanwhile'), (it.waiting || []).map((w) => `<div class="k-why">${esc(w)}</div>`).join('')],
        [t('pane_could'), others.map((n) => `<span class="k-tool">${esc(label(n))}</span>`).join(' ')],
        [t('pane_locked'), locked.map((n) => `<span class="k-tool locked">${esc(label(n))}</span>`).join(' ')]
      ]) +
      `<p class="k-hint k-raw-link"><button type="button" class="k-link" data-raw aria-expanded="${!!state.raw}">${esc(t(state.raw ? 'pane_raw_hide' : 'pane_raw'))}</button></p>` +
      (state.raw ? `<pre class="k-raw">${esc(c.input || '')}</pre><pre class="k-raw">${esc(raw)}</pre>` : '')
  }
  if (it.kind === 'letter') {
    return `<div class="k-pane-h"><b>${esc(it.title)}</b><span>${esc(t(it.byAi ? 'ls_letter_ai' : 'ls_letter_std'))}</span></div><div class="k-letter">${esc(it.letter)}</div>`
  }
  return `<div class="k-pane-h"><b>${esc(it.title)}</b><span>${esc(t(it.wait ? 'pane_waiting' : 'pane_waited', { t: dur(it.ms) }))}</span></div>` +
    (it.answer ? `<div class="k-why">${esc(it.answer)}</div>` : '')
}

// ---------- Choices ----------

/** What started a round: the claim, or the tools that finished since the agent's last turn. */
function triggerText(g) {
  if (g.start) return t('dp_start')
  if (!g.trigger.length) return t('dp_new')
  return g.trigger.map((x) => {
    if (x.activity === 'requestPhotos') return t(CUSTOMER_TEXT[x.result])
    if (x.activity === 'decideCase') return t('flow_decided', { d: decisionWord(x.decision) })
    if (x.activity === 'checkPhotos') return t('dp_checked')
    return label(x.activity)
  }).join(', ')
}

/** The first sentence of a text, at most about 140 characters. */
export function firstSentence(text = '') {
  const m = String(text).match(/^.*?[.!?](\s|$)/)
  const s = (m ? m[0] : String(text)).trim()
  return s.length > 160 ? `${s.slice(0, 140).replace(/\s+\S*$/, '')} …` : s
}

const cap = (s) => (s ? `${s.charAt(0).toUpperCase()}${s.slice(1)}` : s)
const viewWords = (list) => list.map((v) => t({ Overview: 'view_overview', 'License plate': 'view_plate', 'Damage detail': 'view_detail' }[v] || v)).join(', ')

/**
 * What a photo check found (its outcome in agentLog), the weightiest point first: not a real photo, a plate that
 * differs from the policy, signs of editing or no forensics, missing views; else "All views present". The tone is the
 * check's own (ok, warn, bad).
 */
export function checkLead(o, d) {
  const fo = o.forensics
  const foWords = !fo ? '' : fo.outage ? t('ag_fo_down') : fo.tone === 'warning'
    ? t('ag_fo_bad', { p: fo.photos.length ? plain(fo.photos.join(', '), d) : t('fb_any_photo') }) : ''
  const problems = [
    o.notReal && t('photo_not_real'),
    o.plateOk === false && t('ag_plate_bad', { k: o.plate, v: d.vars?.caseData?.contractLicensePlate }),
    foWords && t('ag_fo', { f: foWords }),
    o.missing.length && t('missing', { m: viewWords(o.missing) })
  ].filter(Boolean)
  return { text: problems[0] || t('all_views'), tone: o.tone }
}

/** What came of a tool the agent chose (an entry of agentLog with its outcome), in a few words, with its tone. */
export function outcomeText(e, d) {
  const o = e.outcome
  if (!o) return null
  if (e.name === 'checkPhotos') return checkLead(o, d)
  if (e.name === 'requestPhotos') return { text: customerText(o.customer), tone: o.tone }
  if (e.name === 'decideCase') return { text: t('flow_decided', { d: decisionWord(o.decision) }), tone: o.tone }
  return null
}

/** One line under a tool's name in the table's head: what it does. A tool that waits for a person names that person. */
const DESC = { checkPhotos: 'dp_d_checkPhotos', requestPhotos: 'dp_d_requestPhotos', decideCase: 'dp_d_decideCase', completeScope: 'dp_d_completeScope', [ANSWER]: 'dp_d_answer' }
const ROLE = { requestPhotos: 'customer', decideCase: 'handler' }
const roleWord = (who) => t(who === 'customer' ? 'role_customer' : 'role_handler')

const mark = (cls, inner, text) => `<span class="k-dp-m ${cls}" title="${esc(text)}">${inner}<span class="k-sr">${esc(text)}</span></span>`
const small = (s) => `<small>${esc(s)}</small>`

/** The head of a tool's column: its icon, its name, what it does, and for a tool that waits for a person, who that is. */
function columnHead(n) {
  const role = ROLE[n]
  return `<th scope="col" class="k-dp-col"><span class="k-dp-hi" aria-hidden="true">${glyph(n)}</span><b>${esc(label(n))}</b>` +
    `${DESC[n] ? small(t(DESC[n])) : ''}${role ? `<span class="k-dp-role ${role}">${glyph('person')}${esc(roleWord(role))}</span>` : ''}</th>`
}

/** The result of a model call: the tools it chose (or a status update, the file note) and what came of them. */
function callResult(r, entries, d) {
  const c = r.call
  if (!c.tools.length) return { title: t(r.note ? 'ls_note' : 'dp_status'), text: firstSentence(plain(c.answer, d)), tone: '' }
  const tools = entries.filter((e) => e.kind === 'tool')
  const title = (tools.length ? tools : c.tools).map((e) => (e.name === 'checkPhotos' && e.nr > 1 ? t('ag_check_n', { t: label(e.name), n: e.nr }) : label(e.name))).join(' + ')
  const e = tools[0]
  const o = e && outcomeText(e, d)
  if (o) return { title, ...o }
  if (e?.waiting) return { title, text: t(e.waiting === 'customer' ? 'st_wait_photo' : 'flow_handler_wait'), tone: 'warn' }
  if (e?.running) return { title, text: t('dp_running'), tone: 'run' }
  if (e?.name === 'completeScope') return { title, text: t('dp_complete'), tone: '' }
  return { title, text: '', tone: '' }
}

function callRow(r, columns, entries, d) {
  const c = r.call
  const lockedText = c.stillRunning?.length ? t('dp_locked_by', { s: c.stillRunning.map(label).join(', ') }) : t('dp_locked')
  const offered = c.offered || []
  // a status update while the agent waits is no choice of a tool: lighter, so that the tools stand out
  const status = !c.tools.length && !r.note
  const cells = columns.map((n) => {
    if (r.chosen.includes(n)) return `<td>${mark(`on${status ? ' text' : ''}`, glyph(n), t('dp_chosen'))}</td>`
    if (r.locked.includes(n)) return `<td>${mark('locked', glyph('lock'), lockedText)}</td>`
    // a tool this call was not offered stays empty
    if (n !== ANSWER && offered.length && !offered.includes(n)) return '<td></td>'
    return `<td>${mark('free', '', t('dp_free'))}</td>`
  }).join('')
  const res = callResult(r, entries, d)
  return `<tr class="k-dp-c${status ? ' text' : ''}"><th scope="row" class="k-dp-nr"><b>${esc(t('dp_call', { n: r.nr }))}</b>` +
    `<small><time datetime="${esc(c.time)}">${esc(clock(c.time))}</time> · ${esc(secs(c.durationMs))}</small></th>${cells}` +
    `<td class="k-dp-what${res.tone ? ` ${res.tone}` : ''}"><b>${esc(res.title)}</b>${res.text ? small(res.text) : ''}</td></tr>`
}

/** A person's step after a tool: tinted by who it is, their time span, the person in the tool's column, what came of it. */
function personRow(r, columns, d) {
  const who = roleWord(r.who)
  const span = r.waiting ? (r.start ? t('dp_since', { t: clock(r.start) }) : '') : r.start && r.end ? t('dp_span', { a: clock(r.start), b: clock(r.end) }) : ''
  const cells = columns.map((n) => (n === r.tool ? `<td>${mark(`person ${r.who}${r.waiting ? ' wait' : ''}`, glyph('person'), who)}</td>` : '<td></td>')).join('')
  const title = r.who === 'customer'
    ? t(r.waiting ? 'dp_p_wait_customer' : `dp_p_${r.result}`)
    : (r.waiting ? t('dp_p_wait_handler') : decisionWord(r.decision))
  const details = [
    r.who === 'customer' && r.photo ? cap(plain(r.photo, d)) : '',
    r.who === 'handler' && !r.waiting && r.justification ? `“${r.justification}”` : '',
    !r.waiting && r.ms ? t('dp_dur', { t: dur(r.ms) }) : ''
  ].filter(Boolean)
  return `<tr class="k-dp-p ${r.who}${r.waiting ? ' wait' : ''}"><th scope="row" class="k-dp-nr"><b>${glyph('person')}${esc(who)}</b>` +
    `${span ? small(span) : ''}</th>${cells}<td class="k-dp-what"><b>${esc(title)}</b>${details.map(small).join('')}</td></tr>`
}

/** Not a tool: the process model passes the claim to the claims handler after the agent ended without a decision. */
function afterAgentRows(d, columns) {
  return d.activities.filter((a) => a.activityId === 'decideCaseAfterAgent').map((a) => {
    const waiting = !a.endTime
    const span = waiting ? t('dp_since', { t: clock(a.startTime) }) : t('dp_span', { a: clock(a.startTime), b: clock(a.endTime) })
    const details = [t('flow_after_agent'), !waiting && d.vars.justification ? `“${d.vars.justification}”` : '',
      !waiting ? t('dp_dur', { t: dur(ms(a.endTime) - ms(a.startTime)) }) : ''].filter(Boolean)
    return `<tr class="k-dp-p handler${waiting ? ' wait' : ''}"><th scope="row" class="k-dp-nr"><b>${glyph('person')}${esc(roleWord('handler'))}</b>${small(span)}</th>` +
      `${columns.map(() => '<td></td>').join('')}<td class="k-dp-what"><b>${esc(waiting ? t('dp_p_wait_handler') : decisionWord(d.vars.decision))}</b>` +
      `${details.map(small).join('')}</td></tr>`
  }).join('')
}

/** The legend, above the table: the marks of the cells and the line of the agent's path. */
function legendHtml() {
  const marks = [['on', '', 'dp_chosen'], ['free', '', 'dp_free'], ['locked', glyph('lock'), 'dp_locked'],
    ['person customer', glyph('person'), 'role_customer'], ['person handler', glyph('person'), 'role_handler']]
  return `<ul class="k-dp-legend" aria-label="${esc(t('dp_legend'))}">` +
    marks.map(([cls, inner, key]) => `<li><span class="k-dp-m ${cls}" aria-hidden="true">${inner}</span>${esc(t(key))}</li>`).join('') +
    `<li><span class="k-dp-ln" aria-hidden="true"></span>${esc(t('dp_line'))}</li></ul>`
}

/**
 * The agent's choices as a table: a column per tool offered (its icon, what it does, who it waits for) and one for an
 * answer without a tool; a row per model call with its time and answer time, the rounds as bands with what started
 * them, the people's steps tinted with their time span, and the result of each row; a line through what was chosen.
 */
export function choicesHtml(d, nowMs = Date.now()) {
  const p = decisionPath(d, nowMs)
  const after = afterAgentRows(d, p.columns)
  if (!p.groups.length && !after) return `<div class="k-hint">${esc(t('no_decision_yet'))}</div>`
  const log = agentLog(d)
  const head = `<tr><th scope="col" class="k-dp-nr">${esc(t('dp_call_col'))}</th>${p.columns.map(columnHead).join('')}` +
    `<th scope="col" class="k-dp-what">${esc(t('dp_result'))}</th></tr>`
  // the round's name in the call column, what started it in the result column: the line crosses the band over empty cells
  const body = p.groups.map((g, i) => `<tbody><tr class="k-dp-round"><th scope="rowgroup" class="k-dp-nr">` +
    `<b>${esc(t('dp_round', { n: i + 1 }))}</b></th>${p.columns.map(() => '<td></td>').join('')}` +
    `<td class="k-dp-what">${esc(t('dp_by', { s: triggerText(g) }))}${g.waitMs ? ` · ${esc(t('dp_waited', { t: dur(g.waitMs) }))}` : ''}</td></tr>` +
    g.rows.map((r) => (r.kind === 'call' ? callRow(r, p.columns, log.entries.filter((e) => e.call === r.nr - 1), d) : personRow(r, p.columns, d))).join('') +
    '</tbody>').join('') + (after ? `<tbody>${after}</tbody>` : '')
  return `<p class="k-dp-intro">${esc(t('dp_intro'))}</p>${legendHtml()}` +
    `<div class="k-dp-scroll" role="region" tabindex="0" aria-label="${esc(t('dp_caption'))}"><div class="k-dp-wrap">` +
    `<table class="k-dp"><caption class="k-sr">${esc(t('dp_caption'))}</caption><thead>${head}</thead>${body}</table>` +
    '<svg class="k-dp-line" aria-hidden="true" focusable="false"><path d=""/></svg></div></div>'
}

/** An SVG path through the points [x, y], each step a soft curve that leaves and arrives vertically. */
export function curve(points) {
  const f = (n) => n.toFixed(1)
  return points.map(([x, y], i) => {
    if (!i) return `M${f(x)} ${f(y)}`
    const [px, py] = points[i - 1]
    const m = (py + y) / 2
    return `C${f(px)} ${f(m)} ${f(x)} ${f(m)} ${f(x)} ${f(y)}`
  }).join(' ')
}

const lines = new WeakMap()

function stopLine(el) {
  lines.get(el)?.disconnect()
  lines.delete(el)
}

/**
 * The line through the chosen cells and the people's steps, in their order, as soft curves from row to row; placed
 * again when the table's size changes.
 */
function drawLine(el) {
  stopLine(el)
  const wrap = el.querySelector?.('.k-dp-wrap')
  if (!wrap) return
  const place = () => {
    const box = wrap.getBoundingClientRect()
    if (!box.width) return
    const points = [...wrap.querySelectorAll('tbody .k-dp-m.on, tbody .k-dp-m.person')].map((m) => {
      const r = m.getBoundingClientRect()
      return [r.left + r.width / 2 - box.left, r.top + r.height / 2 - box.top]
    })
    wrap.querySelector('.k-dp-line path').setAttribute('d', curve(points))
  }
  place()
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(place)
    observer.observe(wrap)
    lines.set(el, observer)
  }
}

/**
 * Draws the path into el. `state` belongs to the caller and survives redraws: the view (steps or choices), the open
 * step and whether the full request is shown. Steps: the path on the left, the open step beside it.
 */
export function drawPath(el, d, state, nowMs = Date.now()) {
  if (state.view === 'choices') {
    // a redraw keeps the table where the viewer scrolled it
    const left = el.querySelector?.('.k-dp-scroll')?.scrollLeft || 0
    el.innerHTML = choicesHtml(d, nowMs)
    el.onclick = null
    const scroll = el.querySelector?.('.k-dp-scroll')
    if (scroll) scroll.scrollLeft = left
    drawLine(el)
    return
  }
  stopLine(el)
  const p = pathItems(d, nowMs)
  if (!p.items.length) { el.innerHTML = `<div class="k-hint">${esc(t('no_decision_yet'))}</div>`; return }
  // The newest step of the agent stays open while the claim moves on, until the viewer opens another one
  if (!state.pinned || state.node == null || state.node >= p.items.length) p.items.forEach((it, i) => { if (it.kind === 'a') state.node = i })
  // no step of the agent (it ended without choosing one): the newest step of the people
  if (state.node == null || state.node >= p.items.length) state.node = p.items.length - 1
  const nodes = p.items.map((it, i) => {
    const cls = it.kind === 'a' ? 'a' : it.kind === 'letter' ? 'h done' : `h${it.wait ? ' wait' : ''}`
    return `<button type="button" class="k-node ${cls}${i === state.node ? ' sel' : ''}" data-node="${i}">${ic(it.icon)}<b>${esc(it.title)}</b>` +
      `${it.text ? `<small>${esc(it.text)}</small>` : ''}</button>`
  }).join('<span class="k-arr"></span>')
  const total = p.items.reduce((n, it) => n + (it.ms || 0), 0) || 1
  const strip = p.items.filter((it) => it.ms).map((it) =>
    `<i class="${it.kind === 'a' ? '' : 'h'}" data-flex="${Math.max(2, Math.round(100 * it.ms / total))}" title="${esc(`${it.title}: ${dur(it.ms)}`)}"></i>`).join('')
  el.innerHTML = `<div class="k-hint k-flow-hint">${esc(t('flow_hint'))}</div><div class="k-fv"><div>` +
    `<div class="k-flow v">${nodes}</div><div class="k-strip">${strip}</div>` +
    `<div class="k-strip-l"><span><i></i>${esc(t('flow_ai', { t: dur(p.ai) }))}</span><span><i class="h"></i>${esc(t('flow_people', { t: dur(p.people) }))}</span></div>` +
    `</div><div class="k-pane">${paneHtml(p.items[state.node], state, d)}</div></div>`
  applyStyles(el)
  el.onclick = (e) => {
    const n = e.target.closest('[data-node]')
    const r = e.target.closest('[data-raw]')
    if (n) { state.node = +n.dataset.node; state.pinned = true; state.raw = false; drawPath(el, d, state, nowMs) } else if (r) {
      state.raw = !state.raw
      drawPath(el, d, state, nowMs)
      // the button is drawn anew: the focus stays on it
      el.querySelector?.('[data-raw]')?.focus()
    }
  }
}
