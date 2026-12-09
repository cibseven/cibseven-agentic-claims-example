/*
 * The customer reports a claim on the phone (process claim-report, second way in beside the claims system): the
 * policy, date, place, what happened and the photos. A decision table in the process reads the policy; then the claim
 * runs like one from the claims system. For the demo the form is filled in from the claim of the claims system that
 * belongs to the policy; everything can be changed. The same panel is the start form "Customer reports a claim" in
 * the webclient.
 */
import { toBase64 } from './api.js'
import { t } from './i18n.js'
import { $, esc, explainHead, glyph } from './ui.js'
import { POLICIES, uploadName } from './samples.js'

const MAX_BYTES = 8 * 1024 * 1024

/** Draws the report into el; onStarted(businessKey) once the process runs, onCancel() if the customer goes back. */
export function reportPanel(el, { api, onStarted, onCancel = null }) {
  const state = { policy: POLICIES[0].policyNumber, chosen: {}, own: [], urls: {}, claims: [], sending: false }
  POLICIES.forEach((p) => { state.chosen[p.policyNumber] = new Set(p.photos) })
  const current = () => POLICIES.find((p) => p.policyNumber === state.policy)
  const claimOf = (p) => state.claims.find((c) => c.claimNumber === p.claimNumber) || {}

  // the phone shows only what the customer sees; that the form is filled in for the demo stands beside it
  el.innerHTML = `<div class="rp"><div class="ph-wrap"><div class="ph-explain">${explainHead('rp_explain_title')}<p>${esc(t('rp_explain'))}</p>` +
    `<p class="k-demo">${esc(t('rp_hint'))}</p></div><div class="ph-device"><div class="ph-label">${esc(t('ph_label'))}</div>` +
    `<div class="phone"><div class="phone-screen"><div class="phone-bar">${glyph('shield')} ${esc(t('ph_brand'))}</div>` +
    `<div class="ph-hello">${esc(t('rp_title'))}</div>` +
    `<label class="k-l">${esc(t('rp_policy'))}</label><div class="rp-policies" id="rpPolicies"></div>` +
    `<label class="k-l" for="rpDate">${esc(t('rp_date'))}</label><input type="date" id="rpDate">` +
    `<label class="k-l" for="rpPlace">${esc(t('rp_place'))}</label><input type="text" id="rpPlace">` +
    `<label class="k-l" for="rpDesc">${esc(t('rp_desc'))}</label><textarea id="rpDesc" rows="4"></textarea>` +
    `<label class="k-l">${esc(t('rp_photos'))}</label><div class="ph-samples rp-photos" id="rpPhotos"></div>` +
    `<label class="ph-own">${esc(t('fh_own'))}<input type="file" id="rpOwn" accept="image/jpeg,image/png" multiple></label>` +
    `<div class="k-err" id="rpErr" role="alert"></div><button type="button" class="k-btn ph-send" id="rpSend">${esc(t('rp_send'))}</button>` +
    `${onCancel ? `<p class="k-hint"><button type="button" class="k-link" id="rpCancel">${esc(t('rp_cancel'))}</button></p>` : ''}</div></div></div></div></div>`

  function fill() {
    const c = claimOf(current())
    $('#rpDate', el).value = /^\d{4}-\d{2}-\d{2}$/.test(c.damageDate || '') ? c.damageDate : ''
    $('#rpPlace', el).value = c.damageLocation || ''
    $('#rpDesc', el).value = c.description || ''
  }

  function drawPolicies() {
    $('#rpPolicies', el).innerHTML = POLICIES.map((p) => {
      const c = claimOf(p)
      return `<button type="button" class="ph-sample rp-policy${p.policyNumber === state.policy ? ' on' : ''}" data-policy="${esc(p.policyNumber)}">` +
        `<b>${esc(p.policyNumber)}</b><small>${esc([c.policyHolder, c.vehicle].filter(Boolean).join(' · '))}</small></button>`
    }).join('')
  }

  function drawPhotos() {
    const p = current()
    const chosen = state.chosen[p.policyNumber]
    $('#rpPhotos', el).innerHTML = p.photos.map((f) => `<button type="button" class="ph-sample${chosen.has(f) ? ' on' : ''}" data-photo="${esc(f)}">` +
      `<img data-file="${esc(f)}" alt="">${chosen.has(f) ? '' : `<small>${esc(t('rp_left_out'))}</small>`}</button>`).join('') +
      state.own.map((o, i) => `<button type="button" class="ph-sample on" data-own="${i}"><img src="${esc(o.url)}" alt=""><small>${esc(o.file.name)}</small></button>`).join('')
    el.querySelectorAll('img[data-file]').forEach((img) => {
      const f = img.dataset.file
      const set = (url) => { img.src = url }
      if (state.urls[f]) set(state.urls[f])
      else api.sample(f).then((url) => { state.urls[f] = url; set(url) }).catch(() => {})
    })
  }

  el.onclick = (e) => {
    const policy = e.target.closest('[data-policy]')
    const photo = e.target.closest('[data-photo]')
    const own = e.target.closest('[data-own]')
    if (policy) {
      state.policy = policy.dataset.policy
      drawPolicies(); drawPhotos(); fill()
    } else if (photo) {
      const chosen = state.chosen[state.policy]
      if (chosen.has(photo.dataset.photo)) chosen.delete(photo.dataset.photo); else chosen.add(photo.dataset.photo)
      drawPhotos()
    } else if (own) {
      const [gone] = state.own.splice(+own.dataset.own, 1)
      URL.revokeObjectURL(gone.url)
      drawPhotos()
    }
  }
  $('#rpOwn', el).onchange = (e) => {
    for (const file of e.target.files || []) {
      if (!['image/jpeg', 'image/png'].includes(file.type)) { $('#rpErr', el).textContent = t('fh_type'); continue }
      if (file.size > MAX_BYTES) { $('#rpErr', el).textContent = t('fh_size'); continue }
      state.own.push({ file, url: URL.createObjectURL(file) })
    }
    e.target.value = ''
    drawPhotos()
  }
  const cancel = $('#rpCancel', el)
  if (cancel) cancel.onclick = () => onCancel()

  $('#rpSend', el).onclick = async () => {
    const p = current()
    const files = [...state.chosen[p.policyNumber]]
    if (!files.length && !state.own.length) { $('#rpErr', el).textContent = t('rp_need_photo'); return }
    const b = $('#rpSend', el)
    b.disabled = true
    b.textContent = t('fh_sending')
    try {
      const photos = []
      // sent under a customer's name for the photo (detail-from-customer.jpg), not the fixture's (s42-detail.jpg)
      const taken = new Set()
      for (const f of files) {
        const blob = await (await fetch(state.urls[f] || await api.sample(f))).blob()
        photos.push({ fileName: uploadName(f, taken), mimeType: blob.type || 'image/jpeg', base64: await toBase64(blob) })
      }
      for (const o of state.own) photos.push({ fileName: o.file.name, mimeType: o.file.type, base64: await toBase64(o.file) })
      const { businessKey } = await api.reportClaim({
        policyNumber: p.policyNumber, damageDate: $('#rpDate', el).value, damageLocation: $('#rpPlace', el).value.trim(),
        description: $('#rpDesc', el).value.trim(), photos
      })
      onStarted(businessKey)
    } catch (err) {
      $('#rpErr', el).textContent = t('err_report', { m: err.message })
      b.disabled = false
      b.textContent = t('rp_send')
    }
  }

  drawPolicies()
  drawPhotos()
  // the demo values: the claims of the claims system (empty fields if it is down)
  api.claims().then((claims) => { state.claims = claims; drawPolicies(); fill() }).catch(() => {})
}
