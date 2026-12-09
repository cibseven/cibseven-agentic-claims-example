/*
 * The customer's screens. customerView: the phone for one claim, kept up to date — while the agent asks for a photo,
 * the request and the photo to send; otherwise where the claim stands and, at the end, the letter and the button that
 * closes "My claim". It is the webclient form of "Upload photos" and "My claim". customerDesk: the customer's page of
 * the application — her claims on the left, the phone of the chosen one, and reporting a new claim.
 */
import { phonePanel, phoneStage } from './phone.js'
import { reportPanel } from './report.js'
import { t } from './i18n.js'
import { $, agoHtml, esc, loadErrorHtml, tickAgo } from './ui.js'

export function customerView(root, { api, id, onSent = () => {}, onClosed = () => {} }) {
  root.innerHTML = '<div class="cu-phone" id="cuPhone"></div>'
  let d = null
  let panel = null
  let sig = ''
  let sentTask = null
  let sentAt = 0
  let timer = null
  let stopped = false

  function draw() {
    const stage = phoneStage(d, sentAt ? sentTask : null)
    const s = JSON.stringify([stage, d.vars.customerLetter])
    if (s !== sig) {
      sig = s
      panel = phonePanel($('#cuPhone', root), { api, d, stage, onSent: sent, onClosed: closed })
    }
    panel?.update(d)
  }

  function sent(taskId) {
    sentTask = taskId
    sentAt = Date.now()
    setTimeout(() => { sentAt = 0; sentTask = null; if (d && !stopped) draw() }, 3500)
    onSent(taskId)
    poll()
  }

  function closed(taskId) {
    onClosed(taskId)
    poll()
  }

  async function poll() {
    clearTimeout(timer)
    if (stopped) return
    try {
      d = await api.caseDetails(id)
    } catch (err) {
      root.innerHTML = `<div class="k-card"><div class="k-err" role="alert">${esc(err.status === 404 ? t('my_gone') : t('err_load', { m: err.message }))}</div></div>`
      return
    }
    if (stopped) return
    draw()
    if (!d.end || d.myClaim) timer = setTimeout(poll, d.end ? 4000 : 2000)
  }

  if (!id) root.innerHTML = `<div class="k-card"><div class="k-err">${esc(t('my_gone'))}</div></div>`
  else poll()
  return { stop() { stopped = true; clearTimeout(timer) } }
}

const REPORT = 'report'

/** The customer's page: her open claims (and those whose letter she has not closed yet), one phone, a new report. */
export function customerDesk(el, { api }) {
  let cases = []
  let open = new Set()
  let selected = null
  let expected = null
  let current = null
  let currentKey = null
  let timer = null
  let stopped = false
  let sig = ''
  // why the list could not be loaded ('' when it could)
  let error = ''
  // nothing is said about an empty list before the engine has answered once
  let loaded = false
  let clock = null

  el.innerHTML = `<div class="layout"><aside class="rail"><h3 class="rail-h">${esc(t('cu_claims'))}</h3><div id="cuList"></div>` +
    `<p class="ls-report"><button type="button" class="k-btn ghost" data-report>${esc(t('cu_report'))}</button></p></aside>` +
    '<main id="main"></main></div>'

  const mine = () => cases.filter((c) => c.id && (!c.finished || open.has(c.businessKey)))

  function badge(c) {
    if (c.task?.taskDefinitionKey === 'requestPhotos') return ['warn', t('cu_your_turn')]
    if (c.finished) return ['ok', t('cu_letter')]
    return ['run', t('cu_running')]
  }

  function drawList() {
    $('#cuList', el).innerHTML = loadErrorHtml(error) + (mine().map((c) => {
      const [cls, text] = badge(c)
      return `<button type="button" class="ls-case${c.key === selected ? ' on' : ''}" data-case="${esc(c.key)}"><div class="ls-row">` +
        `<b>${esc(c.claimNumber || t('new_claim'))}</b><span class="k-pill ${cls}">${esc(text)}</span></div>` +
        `<small>${esc(c.vehicle)} · ${agoHtml(c.start)}</small></button>`
    }).join('') || (error || !loaded ? '' : `<div class="k-hint">${esc(t('cu_none'))}</div>`))
  }

  function drawMain() {
    const c = mine().find((x) => x.key === selected) || null
    const key = selected === REPORT ? REPORT : c ? c.id : 'none'
    if (key === currentKey) return
    current?.stop()
    current = null
    currentKey = key
    const main = $('#main', el)
    if (key === REPORT) {
      reportPanel(main, {
        api,
        onStarted: async (businessKey) => { expected = businessKey; select(null); await load() },
        onCancel: () => select(mine()[0]?.key ?? null)
      })
    } else if (c) {
      current = customerView(main, { api, id: c.id, onSent: load, onClosed: load })
    } else {
      main.innerHTML = `<div class="k-card"><div class="k-hint">${esc(t('cu_pick'))}</div></div>`
    }
  }

  function select(key) {
    selected = key
    drawList()
    drawMain()
  }

  async function load() {
    try {
      [cases, open] = await Promise.all([api.cases(), api.openMyClaims()])
      error = ''
    } catch (err) {
      error = err.message || String(err)
      loaded = true
      if (stopped) return
      const s = `error:${error}`
      if (s !== sig) { sig = s; drawList() }
      return
    }
    loaded = true
    if (stopped) return
    if (expected) {
      const hit = cases.find((c) => c.businessKey === expected && c.id)
      if (hit) { expected = null; select(hit.key); return }
    }
    // while none of her claims is open, the newest one opens by itself (the list is newest first); not while a claim
    // she has just reported is on its way
    if (selected !== REPORT && !expected && !mine().some((c) => c.key === selected)) {
      const newest = mine()[0]?.key ?? null
      if (newest !== selected) { select(newest); return }
    }
    const s = JSON.stringify([mine().map((c) => [c.key, badge(c)[1]]), loaded])
    if (s !== sig) { sig = s; drawList() }
    drawMain()
  }

  el.onclick = (e) => {
    if (e.target.closest('[data-report]')) { select(REPORT); return }
    const item = e.target.closest('[data-case]')
    if (item) select(item.dataset.case)
  }

  async function poll() {
    await load()
    if (!stopped) timer = setTimeout(poll, expected ? 1200 : 3000)
  }

  drawList()
  poll()
  // "just now" becomes "2 min ago" without drawing the list again
  clock = setInterval(() => tickAgo(el), 30000)
  return { stop() { stopped = true; clearTimeout(timer); clearInterval(clock); current?.stop() } }
}
