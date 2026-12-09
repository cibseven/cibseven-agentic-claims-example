/*
 * The control center itself: on the left the claims new in the claims system and the claims being handled, on the
 * right the chosen claim, or a short welcome while none is chosen. Used by the page of the application after sign-in
 * (app.js) and by the form of the control center in the webclient (forms/control-center.js); only the client (api.js)
 * differs.
 */
import { status } from './model.js'
import { t } from './i18n.js'
import { $, agoHtml, askHtml, esc, glyph, keepFocus, loadErrorHtml, reveal, tickAgo } from './ui.js'
import { pill } from './view.js'
import { caseView, pendingView } from './case.js'

function remember(key, value) {
  try { if (value) sessionStorage.setItem(key, value); else sessionStorage.removeItem(key) } catch { /* without storage */ }
}
function recall(key) {
  try { return sessionStorage.getItem(key) } catch { return null }
}

/** A claim new in the claims system: its number on a line of its own, who and what, then the photos and its button. */
export function inboxClaimHtml(c, { run = null, last = null, taking = false } = {}) {
  const act = run ? `<button type="button" class="k-btn ghost" data-go="${esc(run.key)}">${esc(t('ls_go'))}</button>`
    : `<button type="button" class="k-btn${last ? ' ghost' : ''}" data-take="${esc(c.claimNumber)}"${taking ? ' disabled' : ''}>` +
      `${esc(t(taking ? 'ls_taking' : last ? 'ls_again' : 'ls_take'))}</button>`
  return `<div class="ls-claim"><b class="ls-nr">${esc(c.claimNumber)}</b>` +
    `<small>${esc(c.policyHolder)} · ${esc(c.vehicle)} · ${esc(c.contractLicensePlate || '')}</small>` +
    `<p class="ls-desc">${esc(c.description)}</p><div class="ls-foot"><small>${esc(t('ls_photos', { n: c.photos ?? '' }))}</small>${act}</div>` +
    `${!run && last ? `<small class="ls-done">${esc(t('ls_handled', { s: pill(last).sentence }))}</small>` : ''}</div>`
}

/** The question before removing the completed claims, and what came of it: one or more, and those that failed. */
export function cleanQuestion(n) {
  return n === 1 ? t('ls_clean_q_1') : t('ls_clean_q', { n })
}
export function cleanResult({ removed = 0, failed = 0 }) {
  if (failed) return { note: t('ls_clean_part', { r: removed, f: failed }), failed: true }
  return { note: removed === 1 ? t('ls_cleaned_1') : t('ls_cleaned', { n: removed }), failed: false }
}

/** The empty main area: what the control center does, in four steps. */
export function welcomeHtml() {
  const steps = [['doc', 'wl_1'], ['checkPhotos', 'wl_2'], ['requestPhotos', 'wl_3'], ['decideCase', 'wl_4']]
  return `<section class="k-card wl"><h2>${esc(t('wl_title'))}</h2><p>${esc(t('wl_text'))}</p>` +
    `<ol class="wl-steps" aria-label="${esc(t('wl_steps'))}">${steps.map(([icon, key]) =>
      `<li><span class="wl-ic" aria-hidden="true">${glyph(icon)}</span><b>${esc(t(key))}</b><small>${esc(t(`${key}_s`))}</small></li>`).join('')}</ol></section>`
}

/**
 * The control center for a signed-in client: the claims new in the claims system, the claims being handled, the chosen
 * claim (without the customer's phone: the customer has a page and a task of her own). The same view is the form of
 * the control center in the webclient (forms/control-center.js).
 */
export function deskView(el, { api, side = true }) {
  let cases = []
  let inbox = []
  let inboxDown = false
  // nothing is said about an empty list before the engine has answered once
  let loaded = false
  // why the list could not be loaded ('' when it could); the list keeps what it showed before
  let listError = ''
  // a takeover that failed: said above the list, its button can be pressed again
  let takeError = ''
  const taking = new Set()
  let selected = recall('cd-selected')
  let expected = null
  let current = null
  let currentKey = null
  let timer = null
  let inboxTimer = null
  let clock = null
  let stopped = false
  let listSig = ''
  // removing claims: the question on the page, the request running, what came of it (also of a claim removed in its
  // own view), until the next action
  const clean = { asking: false, busy: false, note: '', failed: false }

  el.innerHTML = `<div class="layout"><aside class="rail"><div class="k-card"><h3>${esc(t('ls_inbox'))} <span class="k-tag sim">${esc(t('sim'))}</span></h3><div id="inbox"></div></div>` +
    `<h3 class="rail-h">${esc(t('ls_cases'))}</h3><div id="cases"></div><div class="k-hint" id="clean"></div></aside><main id="main"></main></div>`

  const runningCase = (nr) => cases.find((c) => c.claimNumber === nr && !c.finished && !(c.takeover && c.incident))
  const lastCase = (nr) => cases.find((c) => c.claimNumber === nr && c.finished)

  function select(key) {
    selected = key
    remember('cd-selected', key)
    // a note about a removal stays until the next claim is picked
    if (key) { clean.note = ''; clean.failed = false }
    drawList()
    drawMain()
  }

  function drawInbox() {
    const box = $('#inbox', el)
    if (inboxDown) { box.innerHTML = `<div class="k-hint">${esc(t('ls_inbox_down'))}</div>`; return }
    box.innerHTML = inbox.map((c) => inboxClaimHtml(c, { run: runningCase(c.claimNumber), last: lastCase(c.claimNumber), taking: taking.has(c.claimNumber) })).join('')
  }

  function drawList() {
    drawInbox()
    // a list that cannot be loaded (403, engine down) says so, instead of "No claims yet"; so does a failed takeover
    const error = (takeError ? `<p class="k-err" role="alert">${esc(takeError)}</p>` : '') + loadErrorHtml(listError)
    $('#cases', el).innerHTML = error + (cases.map((c) => {
      const p = pill(c)
      return `<button type="button" class="ls-case${c.key === selected ? ' on' : ''}" data-case="${esc(c.key)}"><div class="ls-row"><b>${esc(c.policyHolder || c.claimNumber || t('new_claim'))}</b>` +
        `<span class="k-pill ${p.cls}">${esc(p.text)}</span></div><small>${esc(c.claimNumber)} · ${agoHtml(c.start)}</small></button>`
    }).join('') || (error || !loaded ? '' : `<div class="k-hint">${esc(t('ls_no_cases'))}</div>`))
    drawClean()
  }

  /** "Remove completed claims", asked on the page: confirm() may be blocked in the webclient's frame. */
  function drawClean() {
    const box = $('#clean', el)
    const finished = cases.filter((c) => c.id && c.finished).length
    if (!finished) clean.asking = false
    keepFocus(box, () => {
      box.innerHTML = clean.busy ? esc(t('deleting'))
        : clean.asking ? askHtml(cleanQuestion(finished))
          : `${finished ? `<button type="button" class="k-link" id="cleanUp">${esc(t('ls_clean'))}</button> ` : ''}` +
            `${clean.note ? `<span class="ls-note${clean.failed ? ' k-err' : ''}" role="status">${esc(clean.note)}</span>` : ''}`
    })
    const link = $('#cleanUp', box)
    if (link) link.onclick = () => { clean.asking = true; clean.note = ''; clean.failed = false; drawClean(); reveal($('.k-ask', box)) }
    if (!clean.asking) return
    $('[data-ask="no"]', box).onclick = () => { clean.asking = false; drawClean(); $('#cleanUp', box)?.focus() }
    $('[data-ask="yes"]', box).onclick = async () => {
      clean.asking = false
      clean.busy = true
      drawClean()
      let result
      try {
        result = cleanResult(await api.removeFinishedCases(cases))
      } catch (err) {
        result = { note: t('err_clean', { m: err.message }), failed: true }
      }
      if (cases.find((c) => c.key === selected)?.finished) select(null)
      // the note once the list shows what is left
      await loadCases()
      Object.assign(clean, { busy: false, ...result })
      drawClean()
    }
  }

  function drawMain() {
    const c = cases.find((x) => x.key === selected) || null
    const key = c ? (c.id ? `case:${c.id}` : `pending:${c.key}:${c.incident?.id || ''}`) : 'none'
    if (key === currentKey) return
    current?.stop()
    current = null
    currentKey = key
    const main = $('#main', el)
    if (!c) { main.innerHTML = welcomeHtml(); return }
    if (!c.id) { pendingView(main, { api, c, done: () => { select(null); loadCases() } }); return }
    current = caseView(main, {
      api, id: c.id, phone: false, side,
      changed: (view) => { Object.assign(c, view); drawList(); loadCases() },
      // the claim was removed in its own view: back to the welcome, the list says what happened
      removed: ({ claimNumber = '', canceled = false } = {}) => {
        Object.assign(clean, { note: t(canceled ? 'ls_canceled' : 'ls_removed', { n: claimNumber }), failed: false })
        cases = cases.filter((x) => x.key !== c.key)
        select(null)
        loadCases()
      }
    })
  }

  el.onclick = async (e) => {
    const go = e.target.closest('[data-go]')
    const take = e.target.closest('[data-take]')
    const item = e.target.closest('[data-case]')
    if (go) select(go.dataset.go)
    else if (item) select(item.dataset.case)
    else if (take) {
      const nr = take.dataset.take
      taking.add(nr)
      takeError = ''
      clean.note = ''
      drawList()
      try {
        expected = (await api.takeOver(nr)).businessKey
        await loadCases()
      } catch (err) {
        takeError = t('err_take', { m: err.message })
      }
      taking.delete(nr)
      drawList()
    }
  }

  async function loadInbox() {
    try { inbox = await api.claims(); inboxDown = false } catch { inboxDown = true; inboxTimer = setTimeout(loadInbox, 10000) }
    drawInbox()
  }

  async function loadCases() {
    try {
      cases = await api.cases()
      listError = ''
    } catch (err) {
      listError = err.message || String(err)
      const s = `error:${listError}`
      if (s !== listSig) { listSig = s; drawList() }
      return
    } finally {
      loaded = true
    }
    if (expected) {
      const hit = cases.find((c) => c.businessKey === expected && c.id) || cases.find((c) => c.businessKey === expected)
      if (hit) { if (hit.id) expected = null; if (selected !== hit.key) { select(hit.key); return } }
    }
    if (selected && !cases.some((c) => c.key === selected)) { select(null); return }
    const s = JSON.stringify(cases.map((c) => [c.key, status(c).key, c.policyHolder, c.claimNumber])) + inbox.length + loaded
    if (s !== listSig) { listSig = s; drawList() }
    drawMain()
  }

  async function poll() {
    await loadCases()
    if (!stopped) timer = setTimeout(poll, expected ? 1200 : 3000)
  }

  drawList()
  loadInbox()
  poll()
  // "just now" becomes "2 min ago" without drawing the list again
  clock = setInterval(() => tickAgo(el), 30000)
  return {
    stop() { stopped = true; clearTimeout(timer); clearTimeout(inboxTimer); clearInterval(clock); current?.stop() }
  }
}
