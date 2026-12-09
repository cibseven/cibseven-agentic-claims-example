/*
 * Small helpers of the screens: escaping, dates and times (en-US), the photo credits, questions on the page, icons.
 * The screens are built from HTML strings; every value from the engine or the model goes through esc(). The
 * application's Content Security Policy refuses inline style attributes, so positions and widths are written as data
 * attributes and set through the DOM by applyStyles().
 */
import { LOCALE, t } from './i18n.js'

export const $ = (s, root = document) => root.querySelector(s)
export const $$ = (s, root = document) => [...root.querySelectorAll(s)]

/** The attribution of the photos of claim S-2026-0042 (CC BY 2.0), wherever they can appear. */
export function creditsHtml() {
  return `${esc(t('credits'))} <a href="https://www.flickr.com/photos/97202111@N03/50841158482/" target="_blank" rel="noopener noreferrer">“2020 Volkswagen ID.4 Pro (Netherlands) front view”</a> ` +
    `${esc(t('credits_by'))} Dennis Elzinga, <a href="https://creativecommons.org/licenses/by/2.0/" target="_blank" rel="noopener noreferrer">CC BY 2.0</a>.`
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c])

/** Milliseconds as "42 s" or "3 min 05 s". */
export function dur(ms) {
  const s = Math.max(0, Math.round((ms || 0) / 1000))
  return s < 60 ? t('dur_s', { n: s }) : t('dur_m', { m: Math.floor(s / 60), s: String(s % 60).padStart(2, '0') })
}

/** A short duration with one decimal under a minute, as the model's answer times: "1.6 s"; longer as dur(). */
export function secs(ms) {
  const n = Math.max(0, ms || 0)
  return n < 60000 ? t('dur_s', { n: (n / 1000).toFixed(1) }) : dur(n)
}

/** Date and time of day: "Nov 24, 2026, 10:02 AM". */
export function dateTime(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleString(LOCALE, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/** Time from fromIso until toIso, or until nowMs. */
export function between(fromIso, toIso, nowMs = Date.now()) {
  if (!fromIso) return ''
  return dur((toIso ? new Date(toIso).getTime() : nowMs) - new Date(fromIso).getTime())
}

/** Time of day with seconds: "10:00:05 AM". */
export function clock(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

/** A calendar date such as the date of loss ("Nov 17, 2026"): an ISO date is shown without a shift by the time zone. */
export function day(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return String(value || '')
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

/** How long ago, for the lists. */
export function ago(iso, nowMs = Date.now()) {
  if (!iso) return ''
  const s = Math.max(0, Math.round((nowMs - new Date(iso).getTime()) / 1000))
  if (s < 60) return t('rel_now')
  if (s < 3600) return t('rel_min', { m: Math.round(s / 60) })
  return new Date(iso).toLocaleString(LOCALE, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/** How long ago as an element whose text tickAgo() keeps current, without drawing the list again. */
export function agoHtml(iso, nowMs = Date.now()) {
  return iso ? `<time data-ago="${esc(iso)}" datetime="${esc(iso)}">${esc(ago(iso, nowMs))}</time>` : ''
}

/** Brings every time of agoHtml under root up to date ("just now" becomes "2 min ago"); the lists call it every 30 s. */
export function tickAgo(root, nowMs = Date.now()) {
  $$('[data-ago]', root).forEach((el) => {
    const text = ago(el.dataset.ago, nowMs)
    if (el.textContent !== text) el.textContent = text
  })
}

/** Sets what the CSP does not allow as markup: box positions (data-box="x,y,w,h" in %) and flex shares (data-flex). */
export function applyStyles(root) {
  $$('[data-box]', root).forEach((el) => {
    const [x, y, w, h] = el.dataset.box.split(',')
    Object.assign(el.style, { left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` })
  })
  $$('[data-flex]', root).forEach((el) => { el.style.flex = el.dataset.flex })
}

/**
 * A question on the page instead of confirm(), which the webclient's frame may block: the question, then the safe
 * choice (first) and the button that acts, each named by what it does ("Keep running", "Cancel and delete"; by default
 * "Keep" and "Delete"). The buttons carry data-ask="no" and data-ask="yes".
 */
export function askHtml(question, { no = t('ask_keep'), yes = t('ask_delete') } = {}) {
  return `<div class="k-ask" role="alertdialog" aria-label="${esc(question)}"><p>${esc(question)}</p>` +
    `<button type="button" class="k-btn ghost" data-ask="no">${esc(no)}</button>` +
    `<button type="button" class="k-btn" data-ask="yes">${esc(yes)}</button></div>`
}

/** Brings a question of askHtml into view and puts the focus on its safe choice. */
export function reveal(box) {
  if (!box) return
  box.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  box.querySelector('[data-ask="no"]')?.focus({ preventScroll: true })
}

/** Runs draw(), which redraws el, and keeps the focus on the button of the same data-ask, so polling does not drop it. */
export function keepFocus(el, draw) {
  const active = el?.ownerDocument?.activeElement
  const key = active && el.contains(active) ? active.dataset?.ask : null
  draw()
  if (key) el.querySelector(`[data-ask="${key}"]`)?.focus({ preventScroll: true })
}

/** The line a list shows when it could not be loaded (no right to it, the engine down), instead of "nothing there". */
export function loadErrorHtml(message) {
  return message ? `<p class="k-err" role="alert">${esc(t('ls_load_err', { m: message }))}</p>` : ''
}

const ICON = {
  checkPhotos: '<path d="M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13Zm9 15.5-4.4-4.4"/>',
  requestPhotos: '<path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.2"/>',
  decideCase: '<path d="M5 12h12M13 7l5 5-5 5"/>',
  completeScope: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  answer: '<path d="M4 5h16v11H10l-5 4v-4H4z"/>',
  person: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c0-3.9 3.1-6.4 7-6.4s7 2.5 7 6.4"/>',
  letter: '<path d="M4 6h16v12H4z"/><path d="m4 7 8 6 8-6"/>',
  lock: '<rect x="6" y="11" width="12" height="9" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
  doc: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/>',
  shield: '<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z"/>',
  alert: '<path d="M12 4 3 20h18z"/><path d="M12 10v4.5M12 17.5v.01"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.5 2"/>',
  wait: '<path d="M7 4h10M7 20h10M8 4c0 5 8 5 8 8s-8 3-8 8M16 4c0 5-8 5-8 8s8 3 8 8"/>'
}

/** A round icon of the agent's path (a tool by its name, or person, letter). */
export function ic(name) {
  return `<span class="k-ic"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[name] || ICON.person}</svg></span>`
}

/** A small inline icon. */
export function glyph(name) {
  return `<svg class="k-glyph" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[name] || ''}</svg>`
}

/**
 * Arrow keys in a group of role="radio" buttons, as in a native radio group: the index of the radio the key moves to
 * (Right and Down the next, Left and Up the previous, round the end), or -1 for any other key.
 */
export function radioStep(index, key, count) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[key]
  if (!step || !count) return -1
  return (index + step + count) % count
}

/**
 * A keydown handler (for onkeydown of an element around them) that moves the role="radio" buttons of a
 * role="radiogroup" with the arrow keys: the focus goes to the next radio and pick(radio) chooses it. Only the chosen
 * radio (else the first) is in the tab order (markRadios).
 */
export function radioKeys(pick) {
  return (e) => {
    const radio = e.target?.closest?.('[role="radio"]')
    const group = radio?.closest('[role="radiogroup"]')
    if (!group) return
    const all = [...group.querySelectorAll('[role="radio"]')]
    const next = all[radioStep(all.indexOf(radio), e.key, all.length)]
    if (!next) return
    e.preventDefault()
    pick(next)
    next.focus()
  }
}

/** After a choice: aria-checked, the look (class on) and the tab order of the radios under root; isOn(radio) says which. */
export function markRadios(root, isOn) {
  root.querySelectorAll('[role="radiogroup"]').forEach((group) => {
    const all = [...group.querySelectorAll('[role="radio"]')]
    const on = all.filter(isOn)
    all.forEach((r, i) => {
      const checked = on.includes(r)
      r.setAttribute('aria-checked', String(checked))
      r.classList.toggle('on', checked)
      r.tabIndex = checked || (!on.length && i === 0) ? 0 : -1
    })
  })
}

/** The heading of the viewer's side beside the customer's phone, with the mark that the customer channel is simulated. */
export const explainHead = (key) => `<div class="k-card-h"><h3>${esc(t(key))}</h3><span class="k-tag sim">${esc(t('ph_sim'))}</span></div>`

/** Scrolls el into view, smoothly unless the viewer asked for less motion. */
export function scrollToEl(el) {
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  el?.scrollIntoView?.({ behavior: still ? 'auto' : 'smooth', block: 'start' })
}
