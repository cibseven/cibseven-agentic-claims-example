/*
 * The customer's phone: while the agent asks for a photo, its request and the photo to send; otherwise "my claim":
 * where it stands and, at the end, the letter and the button that closes "My claim" (the customer's own process). The
 * customer channel is simulated; the photo goes to the engine as the file variable of "Upload photos". The phone shows
 * only what the customer sees; what the viewer of the demo needs (what the phone stands for, the sample photos to
 * send) stands beside it. The same panel is the customer's form in the webclient.
 */
import { stations } from './model.js'
import { toBase64 } from './api.js'
import { t } from './i18n.js'
import { $, esc, explainHead, glyph, markRadios, radioKeys } from './ui.js'
import { taskReady } from './decision.js'
import { SAMPLES } from './samples.js'

const FILE_NAME = 'overview-from-customer.jpg'
const MAX_BYTES = 8 * 1024 * 1024

/** Where a running claim stands for the customer: checking, deciding or writing (the letter). */
function progress(d) {
  const st = stations(d)
  return st[4].state === 'active' ? 'writing' : st[3].state === 'active' ? 'deciding' : 'checking'
}

/** Which screen the phone shows: request (with the task id), thanks, or the claim's state. */
export function phoneStage(d, sentTaskId) {
  if (d.task?.taskDefinitionKey === 'requestPhotos' && d.task.id !== sentTaskId) return `request:${d.task.id}`
  if (sentTaskId && (!d.task || d.task.id === sentTaskId) && !d.end) return 'thanks'
  if (d.end) return d.myClaim ? 'status:end:open' : 'status:end'
  return `status:${progress(d)}`
}

export function statusHtml(d) {
  const v = d.vars
  if (d.end) {
    // what the letter says, in one line: approved, under review (the letter promises to be in touch), or just the letter
    const done = v.decision === 'settle' ? 'my_done_settle' : v.decision === 'review' ? 'my_done_review' : 'my_done'
    return `<div class="ph-state ok">${esc(t(done))}</div>` +
      (v.customerLetter ? `<div class="ph-letter-h">${esc(t('my_letter'))}</div><div class="k-letter ph-letter">${esc(v.customerLetter)}</div>` : '') +
      (d.myClaim ? `<div class="k-err" id="phErr"></div><button type="button" class="k-btn ph-send" id="phClose">${esc(t('my_close'))}</button>` : '')
  }
  return `<div class="ph-state"><span class="k-ring"></span>${esc(t(`my_${progress(d)}`))}</div><p class="k-hint">${esc(t('my_self'))}</p>`
}

/**
 * The page around the phone: on one side what the viewer of the demo needs (what the phone stands for, the demo
 * controls), on the other the phone, which shows only what the customer sees. Side by side where there is room,
 * else one below the other.
 */
export function phoneWrapHtml(explain, phone) {
  return `<div class="ph-wrap"><div class="ph-explain">${explain}</div><div class="ph-device">${phone}</div></div>`
}

/** The phone with its greeting ("Hello there," without a name) around what the customer sees (inner, HTML). */
export function phoneScreenHtml(d, inner) {
  const name = String(d.vars.caseData?.policyHolder || '').trim()
  return `<div class="ph-label">${esc(t('ph_label'))}</div>` +
    `<div class="phone"><div class="phone-screen"><div class="phone-bar">${glyph('shield')} ${esc(t('ph_brand'))}</div>` +
    `<div class="ph-hello">${esc(name ? t('ph_hello', { n: name }) : t('ph_hello_any'))}</div>${inner}</div></div>`
}

/** The agent's request on the phone: its own words, else which views it asks for, else one more photo. */
export function requestText(v) {
  const views = String(v.views || '').trim()
  return String(v.customerMessage || '').trim() || (views ? t('fh_ask', { v: views }) : t('fh_ask_any'))
}

/** The agent's request on the phone as the customer reads it: the bubble and who wrote it. */
export function requestBubbleHtml(v) {
  return `<div class="k-bubble">${esc(requestText(v))}</div><div class="k-ai">${esc(t('fh_from_ai'))}</div>`
}

/** Draws the phone into el; returns { update(d) } so a chosen photo survives the polling. */
export function phonePanel(el, { api, d, stage, onSent, onClosed = () => {} }) {
  const v = d.vars
  const state = { choice: 'original', own: null, ownUrl: '', sending: false, d }
  const screen = (inner) => phoneScreenHtml(d, inner)

  if (!stage.startsWith('request:')) {
    const explain = stage === 'thanks' ? `${explainHead('ph_req_title')}<p>${esc(t('ph_sent_text'))}</p>`
      : `${explainHead('ph_view_title')}<p>${esc(t('ph_view_text'))}</p>`
    el.innerHTML = phoneWrapHtml(explain, screen(stage === 'thanks' ? `<div class="ph-state ok">${esc(t('fh_thanks'))}</div>` : statusHtml(d)))
    const close = $('#phClose', el)
    if (close) {
      close.onclick = async () => {
        close.disabled = true
        close.textContent = t('saving')
        try {
          await api.closeMyClaim(d.myClaim.id)
          onClosed(d.myClaim.id)
        } catch (err) {
          $('#phErr', el).textContent = t('err_close', { m: err.message })
          close.disabled = false
          close.textContent = t('my_close')
        }
      }
    }
    return { update() {} }
  }

  // The viewer's side: what the phone stands for, then the demo controls, which the customer would not see
  const explain = `${explainHead('ph_req_title')}<p>${esc(t('ph_req_text'))}</p><p><b>${esc(t('ph_req_play'))}</b> ${esc(t('ph_req_play_text'))}</p>` +
    `<fieldset class="ph-demo"><legend>${esc(t('fh_demo'))}</legend>` +
    `<div class="ph-samples" role="radiogroup" aria-label="${esc(t('fh_demo_group'))}">${SAMPLES.map((s) =>
      `<button type="button" role="radio" class="ph-sample" data-sample="${s.id}"><img data-sample-img="${s.id}" alt=""><b>${esc(t(s.title))}</b><small>${esc(t(s.effect))}</small></button>`).join('')}</div>` +
    `<label class="ph-own"><span id="phOwnName">${esc(t('fh_own'))}</span><input type="file" id="phOwn" accept="image/jpeg,image/png"></label></fieldset>`
  el.innerHTML = phoneWrapHtml(explain, screen(
    requestBubbleHtml(v) +
    `<div class="ph-preview"><img id="phPreview" alt=""></div><div class="k-err" id="phErr" role="alert"></div>` +
    `<button type="button" class="k-btn ph-send" id="phSend"></button>`))

  // the sample photos come from the variant: bundled with the page, or from the deployment of the forms
  const urls = {}
  SAMPLES.forEach((s) => {
    api.sample(s.file).then((url) => {
      urls[s.id] = url
      const img = el.querySelector(`[data-sample-img="${s.id}"]`)
      if (img) img.src = url
      show()
    }).catch(() => {})
  })
  const show = () => {
    const preview = state.ownUrl || urls[state.choice] || ''
    if (preview) $('#phPreview', el).src = preview
    else $('#phPreview', el).removeAttribute('src')
    markRadios(el, (b) => b.dataset.sample === state.choice)
    // the customer's own photo by its name; nothing can be chosen while a photo is being sent
    $('#phOwnName', el).textContent = state.own ? t('fh_own_name', { n: state.own.name }) : t('fh_own')
    $('.ph-demo', el).disabled = state.sending
    const ready = taskReady(state.d)
    const b = $('#phSend', el)
    b.textContent = state.sending ? t('fh_sending') : ready ? t('fh_send') : t('decide_wait_turn')
    b.disabled = state.sending || !ready || (!state.own && !urls[state.choice])
  }
  const pick = (b) => {
    if (state.sending) return
    state.choice = b.dataset.sample
    state.own = null
    if (state.ownUrl) URL.revokeObjectURL(state.ownUrl)
    state.ownUrl = ''
    $('#phErr', el).textContent = ''
    show()
  }
  el.querySelectorAll('.ph-sample').forEach((b) => { b.onclick = () => pick(b) })
  // the samples are a radio group: the arrow keys move the choice
  el.onkeydown = radioKeys(pick)
  $('#phOwn', el).onchange = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!['image/jpeg', 'image/png'].includes(file.type)) { $('#phErr', el).textContent = t('fh_type'); return }
    if (file.size > MAX_BYTES) { $('#phErr', el).textContent = t('fh_size'); return }
    if (state.ownUrl) URL.revokeObjectURL(state.ownUrl)
    state.own = file
    state.ownUrl = URL.createObjectURL(file)
    state.choice = null
    $('#phErr', el).textContent = ''
    show()
  }
  $('#phSend', el).onclick = async () => {
    state.sending = true; show()
    try {
      let blob = state.own
      let fileName = state.own?.name
      if (!blob) {
        const res = await fetch(urls[state.choice])
        if (!res.ok) throw new Error('sample photo not found')
        blob = await res.blob()
        fileName = FILE_NAME
      }
      await api.sendPhoto(state.d.task.id, { fileName, mimeType: blob.type || 'image/jpeg', base64: await toBase64(blob) })
      onSent(state.d.task.id)
    } catch (err) {
      state.sending = false
      $('#phErr', el).textContent = t('err_send', { m: err.message })
      show()
    }
  }
  show()
  return { update(fresh) { state.d = fresh; show() } }
}
