/*
 * The AI agent's panel beside the claim (below it, before the agent's path, where the page is narrow): the tools of
 * the process model with how often the agent chose each, the number of model calls and the AI's total answer time, and
 * the agent's steps in short, one row each in the look of the Steps view: icon, title, time and at most one short
 * result; the live state is the last row. The details stay in the agent's path below: each row opens its step there.
 */
import { agentLog } from './model.js'
import { t } from './i18n.js'
import { clock, dur, esc, glyph, ic } from './ui.js'
import { decisionWord, outcomeText, pathItems, toolLabel } from './path.js'

/**
 * The rows of the panel: the takeover, then one row per step of the agent's path (pathItems), in its order, with node
 * = the index of that step in the path; while the AI works, "working now" as the last row. Each row: kind (start, a,
 * h, letter, think), icon, title, time, result ({ text, tone } or null), live (the state now: working, or waiting for a
 * person). Rows without a step in the path have node null.
 */
export function panelRows(d, { working = null, nowMs = Date.now() } = {}) {
  const log = agentLog(d)
  const checks = log.entries.filter((e) => e.kind === 'tool' && e.name === 'checkPhotos')
  let nr = 0
  const rows = [{ kind: 'start', icon: 'doc', title: t('ag_start'), time: d.start, result: null, node: null, live: false }]
  pathItems(d, nowMs).items.forEach((it, node) => {
    if (it.kind === 'a') {
      const tool = it.tool?.name
      let result = null
      if (tool === 'checkPhotos') result = outcomeText(checks[nr++] || {}, d)
      // what the agent proposes when it hands over; the claims handler's decision is the next row
      const proposal = String(it.tool?.args?.proposal || '').toLowerCase()
      if (tool === 'decideCase' && (proposal === 'settle' || proposal === 'review')) result = { text: t('ag_proposes', { d: decisionWord(proposal) }), tone: '' }
      rows.push({ kind: 'a', icon: it.icon, title: it.title, time: it.call?.time || null, result, node, live: false })
    } else if (it.kind === 'letter') {
      rows.push({ kind: 'letter', icon: 'letter', title: it.title, time: it.time || null, result: { text: t(it.byAi ? 'res_ai' : 'res_std'), tone: '' }, node, live: false })
    } else {
      rows.push({ kind: 'h', icon: 'person', title: it.title, time: it.time || null, result: null, node, live: !!it.wait })
    }
  })
  if (working) rows.push({ kind: 'think', icon: null, title: t('ag_now'), time: null, result: { text: working.text, tone: '' }, node: null, live: true })
  return rows
}

/** One row: a button with the step's icon, title, time and result; its accessible name is the title and the time. */
function rowHtml(r, i) {
  const id = `agr-${i}`
  const time = r.time ? clock(r.time) : ''
  const name = [r.title, time].filter(Boolean).join(', ')
  const icon = r.kind === 'think' ? '<span class="k-ic run"><span class="k-ring"></span></span>' : ic(r.icon)
  const cls = r.kind === 'h' ? `h${r.live ? ' wait' : ''}` : r.kind === 'letter' ? 'h done' : r.kind
  return `<li class="ag-r ${cls}${r.live ? ' live' : ''}"><button type="button" class="ag-row" data-row${r.node == null ? '' : ` data-node="${r.node}"`} ` +
    `aria-label="${esc(name)}"${r.result ? ` aria-describedby="${id}"` : ''} title="${esc([r.title, r.result?.text].filter(Boolean).join(' · '))}">` +
    `${icon}<span class="ag-rb"><span class="ag-rh"><b>${esc(r.title)}${r.kind === 'think' ? '<span class="k-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>' : ''}</b>` +
    `${time ? `<time datetime="${esc(r.time)}">${esc(time)}</time>` : ''}</span>` +
    `${r.result ? `<span class="ag-rr${r.result.tone ? ` ${r.result.tone}` : ''}" id="${id}">${esc(r.result.text)}</span>` : ''}</span></button></li>`
}

/**
 * The panel as HTML. working: what the AI does now ({ text } of now() while it works, else null), the last row while
 * no person is waited for.
 */
export function agentHtml(d, working = null, nowMs = Date.now()) {
  const log = agentLog(d)
  const tools = log.tools.map((x) => `<li${x.n ? '' : ' class="none"'} title="${esc(t('ag_count', { t: toolLabel(x.name), n: x.n }))}">` +
    `${glyph(x.name)}${esc(toolLabel(x.name))} <b>${x.n}×</b></li>`).join('')
  const calls = log.calls === 0 ? t('ag_calls_0') : log.calls === 1 ? t('ag_calls_1') : t('ag_calls', { n: log.calls })
  const meta = log.calls ? `${calls} · ${t('ag_time', { t: dur(log.modelMs) })}` : calls
  return `<div class="ag-head"><div class="k-card-h"><h3>${esc(t('ag_title'))}</h3>` +
    `<button type="button" class="k-btn ghost k-sm" data-goto-path>${esc(t('ag_path'))}</button></div>` +
    `<p class="ag-intro">${esc(t('ag_intro'))}</p><ul class="ag-tools" aria-label="${esc(t('ag_tools'))}">${tools}</ul>` +
    `<p class="ag-meta" title="${esc(t('ag_time_why'))}">${esc(meta)}</p></div>` +
    `<ol class="ag-steps" aria-label="${esc(t('ag_log'))}">${panelRows(d, { working, nowMs }).map(rowHtml).join('')}</ol>`
}

/**
 * Draws the panel into el. onPath() for its button "Steps and choices"; onStep(node) when a row is chosen: node is the
 * index of its step in the agent's path, or null for a row without one. Where the panel scrolls on its own (beside the
 * claim), the newest row stays in view, unless the viewer scrolled up to read; the focus stays on the same row.
 */
export function drawAgent(el, d, { working = null, onPath = () => {}, onStep = () => {} } = {}) {
  const first = !el.dataset.drawn
  const atEnd = first || el.scrollHeight - el.scrollTop - el.clientHeight < 40
  const top = el.scrollTop
  const active = el.ownerDocument?.activeElement
  const rows = active && el.contains?.(active) ? [...el.querySelectorAll('.ag-row')] : []
  const focused = rows.indexOf(active)
  el.innerHTML = agentHtml(d, working)
  el.dataset.drawn = '1'
  el.scrollTop = atEnd ? el.scrollHeight : top
  if (focused >= 0) el.querySelectorAll('.ag-row')[focused]?.focus({ preventScroll: true })
  el.onclick = (e) => {
    if (e.target.closest('[data-goto-path]')) { onPath(); return }
    const row = e.target.closest('[data-row]')
    if (row) onStep(row.dataset.node == null ? null : +row.dataset.node)
  }
}
