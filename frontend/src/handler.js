/*
 * The claims handler's page of the application: the cases waiting for a decision on the left, the chosen case with the
 * decision on the right — the same view as the webclient form of "Decide claim", without the customer's phone and
 * without cancel or delete.
 */
import { status } from './model.js'
import { t } from './i18n.js'
import { $, agoHtml, esc, loadErrorHtml, tickAgo } from './ui.js'
import { caseView } from './case.js'

export function handlerDesk(el, { api }) {
  let cases = []
  // nothing is said about an empty list before the engine has answered once
  let loaded = false
  let clock = null
  let selected = null
  let current = null
  let currentKey = null
  let timer = null
  let stopped = false
  let sig = ''
  // why the list could not be loaded ('' when it could)
  let error = ''

  el.innerHTML = `<div class="layout"><aside class="rail"><h3 class="rail-h">${esc(t('hd_cases'))}</h3><div id="hdList"></div></aside>` +
    '<main id="main"></main></div>'

  const waiting = () => cases.filter((c) => c.id && status(c).key === 'decision')

  function drawList() {
    $('#hdList', el).innerHTML = loadErrorHtml(error) + (waiting().map((c) =>
      `<button type="button" class="ls-case${c.key === selected ? ' on' : ''}" data-case="${esc(c.key)}"><div class="ls-row">` +
      `<b>${esc(c.policyHolder || c.claimNumber)}</b><span class="k-pill warn">${esc(t('short_decision'))}</span></div>` +
      `<small>${esc(c.claimNumber)} · ${agoHtml(c.start)}</small></button>`
    ).join('') || (error || !loaded ? '' : `<div class="k-hint">${esc(t('hd_none'))}</div>`))
  }

  function drawMain() {
    const c = cases.find((x) => x.key === selected) || null
    const key = c ? c.id : 'none'
    if (key === currentKey) return
    current?.stop()
    current = null
    currentKey = key
    const main = $('#main', el)
    if (!c) { main.innerHTML = `<div class="k-card"><div class="k-hint">${esc(t('hd_pick'))}</div></div>`; return }
    // once decided, the case stays open here until it leaves the list (the letter is being written)
    current = caseView(main, { api, id: c.id, phone: false, manage: false, onDecided: load })
  }

  function select(key) {
    selected = key
    drawList()
    drawMain()
  }

  async function load() {
    try {
      cases = await api.cases()
      error = ''
    } catch (err) {
      error = err.message || String(err)
    }
    loaded = true
    if (stopped) return
    // while no claim is open, the newest one waiting for a decision opens by itself (the list is newest first)
    if (!cases.some((c) => c.key === selected)) selected = waiting()[0]?.key ?? null
    const s = JSON.stringify([error, waiting().map((c) => c.key), loaded, selected])
    if (s !== sig) { sig = s; drawList() }
    drawMain()
  }

  el.onclick = (e) => {
    const item = e.target.closest('[data-case]')
    if (item) select(item.dataset.case)
  }

  async function poll() {
    await load()
    if (!stopped) timer = setTimeout(poll, 3000)
  }

  drawList()
  poll()
  // "just now" becomes "2 min ago" without drawing the list again
  clock = setInterval(() => tickAgo(el), 30000)
  return { stop() { stopped = true; clearTimeout(timer); clearInterval(clock); current?.stop() } }
}
