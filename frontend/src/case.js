/*
 * One claim: head with its facts, the stages and the "now" line; the decision when it is the claims handler's turn;
 * the result card of a finished claim; the findings with the photos; the agent's path (steps or choices); on the
 * application's own pages the AI agent's panel, as a column beside all this where the claim is wide enough, else below
 * the findings, just before the agent's path; with the customer's phone beside them, the panel stays below. The forms
 * of the webclient have no panel: the Tasklist takes the room, and the agent's path below shows the same steps. A row of the panel opens its step in the agent's path. Each part is drawn again only
 * when its data changed, so an open step, a chosen photo or a reason being typed survive the polling; the "now" line
 * ticks every second.
 * The same view is the form "Decide claim" in the webclient: there without the phone (the customer has a task of their
 * own) and without cancel and delete; onDecided tells the webclient that the task is done.
 */
import { listView, status } from './model.js'
import { t } from './i18n.js'
import { $, applyStyles, askHtml, between, esc, keepFocus, reveal, scrollToEl } from './ui.js'
import {
  factsHtml, findCardHtml, handlingTime, isDecisionTask, loadPhotos, now, nowHtml, nowSub, refHtml, resultHtml, stepsHtml, incidentText
} from './view.js'
import { drawPath } from './path.js'
import { decisionPanel, taskReady } from './decision.js'
import { phonePanel, phoneStage } from './phone.js'
import { drawAgent } from './agent.js'

/** From this width of the claim on, the agent's panel is a column beside it (only on the app's own pages, side). */
const WIDE = 900

/** What the engine uses for this claim, view only: the model from the AI connector's call log and the forensics. */
function setupHtml(d) {
  const model = d.agentCalls.find((c) => c.model)?.model
  const fo = String(d.vars.forensicsFinding || '')
  const forensics = !fo ? '' : /not reachable|unavailable/i.test(fo) ? t('setup_down') : /simulation/i.test(fo) ? t('setup_sim') : '✓'
  const rows = [[t('setup_model'), model || t('setup_none')], [t('setup_forensics'), forensics]]
  return `<details class="k-more"><summary>${esc(t('setup_title'))}</summary><div class="k-kv">` +
    rows.filter((r) => r[1]).map((r) => `<div>${esc(r[0])}</div><div>${esc(r[1])}</div>`).join('') +
    `</div><p class="k-hint">${esc(t('setup_hint'))}</p></details>`
}

export function caseView(root, { api, id, changed = () => {}, removed = () => {}, phone: withPhone = true, manage = true, onDecided = null, side = true }) {
  let d = null
  let timer = null
  let ticker = null
  let stopped = false
  let sentTask = null
  let sentAt = 0
  const sig = {}
  const ui = { path: { view: 'steps', node: null, raw: false } }
  let decision = null
  let phone = null

  const viewButton = (view, key) => `<button type="button" data-view="${view}" aria-pressed="${ui.path.view === view}"` +
    `${ui.path.view === view ? ' class="on"' : ''}>${esc(t(key))}</button>`
  // The head's parts are drawn on their own: the "now" line is a live region that stays, only its text changes
  root.innerHTML = `<div class="cv"><div class="cv-cols${withPhone ? ' with-phone' : ''}"><div class="cv-main">` +
    `<div class="k-card cv-head" id="cvHead"><div id="cvErr"></div><div id="cvTop"><div class="k-hint">…</div></div><div id="cvSteps"></div>` +
    `<div id="cvNow" class="cv-now" role="status"></div><div id="cvInc"></div></div>` +
    `<div id="cvTask"></div><div id="cvResult"></div>` +
    `<div class="k-card"><h3>${esc(t('ls_findings'))}</h3><div id="cvFind"></div></div>` +
    `${side ? `<aside class="k-card cv-agent" id="cvAgent" aria-label="${esc(t('ag_title'))}"></aside>` : ''}` +
    `<div class="k-card" id="cvPathCard" tabindex="-1"><div class="k-card-h"><h3>${esc(t('ls_decisions'))}</h3>` +
    `<div class="k-seg" role="group" aria-label="${esc(t('path_view'))}" id="cvView">${viewButton('steps', 'path_steps')}${viewButton('choices', 'path_choices')}</div></div>` +
    `<div id="cvPath"></div></div></div>` +
    `${withPhone ? '<aside class="cv-side" id="cvPhone"></aside>' : ''}</div></div>`

  // Wide: the agent's panel is a column of its own beside the claim, and scrolls on its own; narrow: it stands just
  // before the agent's path. Decided by the claim's own width, so the same code fits the page and a narrow form.
  const cv = $('.cv', root)
  const agentEl = $('#cvAgent', root)
  let wide = null
  function layout() {
    if (!agentEl) return
    const isWide = side && !withPhone && cv.clientWidth >= WIDE
    if (isWide === wide) return
    wide = isWide
    cv.classList.toggle('wide', wide)
    if (wide) {
      // a column that scrolls on its own: reachable by keyboard, the newest entry in view
      $('.cv-cols', root).appendChild(agentEl)
      agentEl.setAttribute('tabindex', '0')
      agentEl.scrollTop = agentEl.scrollHeight
    } else {
      $('#cvPathCard', root).before(agentEl)
      agentEl.removeAttribute('tabindex')
    }
  }
  layout()
  const resized = typeof ResizeObserver === 'function' ? new ResizeObserver(() => layout()) : null
  /** Shows the agent's path in the view steps or choices: the buttons say which, the path is drawn again. */
  function showView(view) {
    ui.path.view = view
    $('#cvView', root).querySelectorAll('[data-view]').forEach((x) => {
      x.classList.toggle('on', x.dataset.view === view)
      x.setAttribute('aria-pressed', String(x.dataset.view === view))
    })
    if (d) drawPath($('#cvPath', root), d, ui.path)
  }
  $('#cvView', root).onclick = (e) => {
    const b = e.target.closest('[data-view]')
    if (b && b.dataset.view !== ui.path.view) showView(b.dataset.view)
  }

  /**
   * A row of the agent's panel chosen: its step opens in the agent's path (in the Steps view, selected as a click on it
   * would), the path comes into view and the focus goes to that step; a row without a step only brings the path.
   */
  function showStep(node) {
    const card = $('#cvPathCard', root)
    if (node != null && d) {
      Object.assign(ui.path, { node, pinned: true, raw: false })
      if (ui.path.view !== 'steps') showView('steps')
      else drawPath($('#cvPath', root), d, ui.path)
    }
    scrollToEl(card)
    const step = node != null ? $('#cvPath .k-node.sel', root) : null
    ;(step || card).focus({ preventScroll: true })
  }

  const once = (key, value, draw) => {
    const s = JSON.stringify(value)
    if (sig[key] === s) return
    sig[key] = s
    draw()
  }

  // Cancel (a running claim) or delete (an ended one), asked on the page: confirm() may be blocked in the webclient's
  // frame. The state survives the head being drawn again by the polling; asking names the action asked about.
  const act = { asking: null, busy: false, err: '' }

  function head() {
    const p = status(listView(d)).key
    const what = !manage ? null : d.end ? 'remove' : 'cancel'
    // a claim that ended while "cancel?" was asked is not deleted on that answer: the question goes
    if (act.asking !== what) act.asking = null
    const el = $('#cvTop', root)
    // The facts on the left; the business key and the action on the right; the question under both
    // the question's buttons say what they do: keep the claim running, or cancel and delete it
    const ask = what === 'cancel' ? askHtml(t('cancel_q'), { no: t('ask_keep_running'), yes: t('ask_cancel_delete') }) : askHtml(t('ls_delete_q'))
    keepFocus(el, () => {
      el.innerHTML = `<div class="cv-top"><div class="cv-id">${factsHtml(d)}</div><div class="cv-side-h">${refHtml(d)}` +
        `<span class="cv-act">${!what || act.asking ? '' : act.busy ? esc(t(what === 'cancel' ? 'canceling' : 'deleting'))
          : `<button type="button" class="k-link" id="cvAct">${esc(t(what === 'cancel' ? 'cancel' : 'ls_delete'))}</button>`}</span></div></div>` +
        `${act.asking ? ask : ''}${act.err ? `<div class="k-err" role="alert">${esc(act.err)}</div>` : ''}`
    })
    $('#cvSteps', root).innerHTML = stepsHtml(d)
    $('#cvInc', root).innerHTML = p === 'incident'
      ? `<details class="k-more"><summary>${esc(t('inc_tech'))}</summary><code class="k-code">${esc(d.incident.activityId)}: ${esc(d.incident.incidentMessage)}</code></details>`
      : ''
    const link = $('#cvAct', el)
    if (link) link.onclick = () => { act.asking = what; act.err = ''; head(); reveal($('.k-ask', el)) }
    const box = act.asking ? $('.k-ask', el) : null
    if (box) {
      $('[data-ask="no"]', box).onclick = () => { act.asking = null; head(); $('#cvAct', el)?.focus() }
      $('[data-ask="yes"]', box).onclick = async () => {
        act.asking = null
        act.busy = true
        stop()
        head()
        try {
          await (what === 'cancel' ? api.cancelCase(id) : api.removeCase(id))
          // the list says what happened: removed (and canceled), and that the claim can be taken over again
          removed({ claimNumber: d.vars.claimNumber || '', canceled: what === 'cancel' })
        } catch (err) {
          act.busy = false
          act.err = t(what === 'cancel' ? 'err_cancel' : 'err_remove', { m: err.message })
          // a running claim is followed again; an ended one has nothing more to load
          if (what === 'cancel') start()
          head()
        }
      }
    }
    tick()
  }

  /** Where the claim stands now; right after the customer sent a photo, that the AI checks it, before the engine says so. */
  function current() {
    if (sentAt && !d.end && (!d.task || d.task.id === sentTask)) {
      const n = { kind: 'run', text: t('st_photo_sent'), who: t('who_check'), since: new Date(sentAt).toISOString() }
      return { ...n, sub: nowSub(n) }
    }
    return now(d)
  }

  // The "now" line is written anew only when its sentence changes, so a screen reader reads each change once; the
  // seconds under it (hidden from screen readers) tick on their own
  function tick() {
    if (!d) return
    const n = current()
    const el = $('#cvNow', root)
    if (el) {
      const key = [n.kind, n.text, n.who || n.sub || ''].join('|')
      if (el.dataset.key !== key) { el.dataset.key = key; el.innerHTML = nowHtml(n) }
      const since = $('.k-now-since', el)
      if (since && n.since) since.textContent = `${n.who ? ' · ' : ''}${between(n.since)}`
    }
    const time = $('#cvTime', root)
    if (time) time.textContent = handlingTime(d)
  }

  function agent() {
    if (!agentEl) return
    const n = current()
    drawAgent(agentEl, d, {
      working: n.kind === 'run' ? n : null,
      onPath: () => showStep(null),
      onStep: showStep
    })
  }

  /** A finished claim: one card with the decision, the file note and the letter. */
  function result() {
    $('#cvResult', root).innerHTML = resultHtml(d)
  }

  function find() {
    const el = $('#cvFind', root)
    // The short labels are in the decision; here each one with what it rests on
    el.innerHTML = findCardHtml(d, setupHtml(d))
    applyStyles(el)
    loadPhotos(el, api)
    const pdf = $('#cvPdf', el)
    // Opened only as a PDF, whatever type the file was stored with, so the browser never renders it as a page; a
    // report that cannot be loaded says so
    if (pdf) {
      pdf.onclick = async () => {
        $('#cvPdfErr', el).textContent = ''
        try { window.open(await api.file(d.files.claimReport.id, 'application/pdf'), '_blank', 'noopener') } catch (err) {
          $('#cvPdfErr', el).textContent = t('err_pdf', { m: err.message })
        }
      }
    }
  }

  function draw() {
    once('head', [d.vars.caseData, d.vars.claimNumber, d.end, d.task?.id, d.incident?.id, status(listView(d)).key, d.activities.length, d.results.length], head)
    tick()
    // the decision: drawn once per task, then only told the newest state (is the agent's turn over?)
    const decTask = isDecisionTask(d.task) ? d.task.id : ''
    once('task', decTask, () => { decision = decTask ? decisionPanel($('#cvTask', root), { api, d, onDone: decided }) : null; if (!decTask) $('#cvTask', root).innerHTML = '' })
    decision?.update(d)
    once('result', [d.end, d.vars.decision, d.vars.customerLetter, d.vars.agentOutput, d.vars.justification], result)
    once('path', [d.agentCalls.length, d.results.length, d.activities.filter((a) => a.endTime).length, d.activities.length, d.vars.customerLetter, d.end, d.task?.id], () => drawPath($('#cvPath', root), d, ui.path))
    const n = current()
    // drawn with the same data as the path, so that a row and its step have the same number
    once('agent', [d.agentCalls.length, d.results.length, d.activities.filter((a) => a.endTime).length, d.activities.length, d.end, d.task?.id,
      d.vars.decision, d.vars.customerLetter, n.kind === 'run' ? n.text : ''], agent)
    once('find', [Object.keys(d.files), d.vars.damageBoxes, d.vars.missingViews, d.vars.licensePlate, d.vars.forensicsFinding, d.vars.photoFinding, d.vars.photosReal, d.vars.receivedPhoto, d.agentCalls[0]?.model], find)
    if (!withPhone) return
    const stage = phoneStage(d, sentAt ? sentTask : null)
    once('phone', [stage, d.vars.customerLetter], () => { phone = phonePanel($('#cvPhone', root), { api, d, stage, onSent, onClosed: reload }) })
    phone?.update(d)
  }

  function decided(taskId) {
    if (onDecided) onDecided(taskId)
    reload()
  }

  function onSent(taskId) {
    sentTask = taskId
    sentAt = Date.now()
    setTimeout(() => { sentAt = 0; sentTask = null; if (d) draw() }, 3500)
    reload()
  }

  let lastKey = ''
  async function load() {
    try {
      d = await api.caseDetails(id)
      const key = `${status(listView(d)).key}|${d.task?.id || ''}|${d.end || ''}`
      if (key !== lastKey) { lastKey = key; changed(listView(d)) }
      $('#cvErr', root).innerHTML = ''
      draw()
    } catch (err) {
      // the claim stays as it was last loaded; the error until the next load that works
      $('#cvErr', root).innerHTML = `<div class="k-err" role="alert">${esc(t('err_load', { m: err.message }))}</div>`
    }
  }

  let generation = 0
  async function poll() {
    const mine = ++generation
    clearTimeout(timer)
    if (stopped) return
    await load()
    // after the end only while the customer's "My claim" is open: the phone shows when it was closed
    if (stopped || mine !== generation || !d || (d.end && !(withPhone && d.myClaim))) return
    const waiting = (d.task && taskReady(d)) || d.incident
    timer = setTimeout(poll, waiting || d.end ? 4000 : 1500)
  }
  function reload() { poll() }
  function start() { stopped = false; resized?.observe(cv); poll(); clearInterval(ticker); ticker = setInterval(tick, 1000) }
  function stop() { stopped = true; clearTimeout(timer); clearInterval(ticker); resized?.disconnect() }

  start()
  return { stop }
}

/** A takeover that has no claim yet: it is reading, or it is on hold with an incident. */
export function pendingView(root, { api, c, done }) {
  if (!c.incident) {
    root.innerHTML = `<div class="k-card cv-pending"><div class="k-now"><span class="k-ring"></span><div>${esc(t('tk_running', { n: c.claimNumber }))}</div></div></div>`
    return
  }
  // on hold, not lost: the cause, that it can be resumed over the REST API, that the claims system is unchanged
  root.innerHTML = `<div class="k-card cv-pending"><div class="k-now"><span class="k-dot bad"></span><div>${esc(t('tk_failed', { n: c.claimNumber }))}` +
    `<small>${esc(incidentText(c.incident))}</small></div></div><p class="cv-hold">${esc(t('tk_hold'))}</p>` +
    `<details class="k-more"><summary>${esc(t('inc_tech'))}</summary><code class="k-code">${esc(c.incident.activityId)}: ${esc(c.incident.incidentMessage)}</code></details>` +
    '<div id="tkAct"></div><div class="k-err" id="tkErr"></div></div>'
  // asked on the page: confirm() may be blocked in the webclient's frame
  const box = $('#tkAct', root)
  const draw = (asking) => {
    box.innerHTML = asking ? askHtml(t('tk_cancel_q')) : `<p><button type="button" class="k-btn ghost" id="tkCancel">${esc(t('tk_cancel'))}</button></p>`
    if (!asking) {
      $('#tkCancel', box).onclick = () => { $('#tkErr', root).textContent = ''; draw(true); reveal($('.k-ask', box)) }
      return
    }
    $('[data-ask="no"]', box).onclick = () => { draw(false); $('#tkCancel', box).focus() }
    $('[data-ask="yes"]', box).onclick = async () => {
      box.innerHTML = `<p class="k-hint">${esc(t('deleting'))}</p>`
      try { await api.cancelTakeover(c.intakeId); done() } catch (err) { $('#tkErr', root).textContent = t('err_cancel', { m: err.message }); draw(false) }
    }
  }
  draw(false)
}
