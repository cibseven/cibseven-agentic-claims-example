/*
 * The claims handler's decision: the AI's recommendation as a lead, the three findings with the photos small beside
 * them, two options as a radio group (one click, or the arrow keys), a reason prefilled from the findings when the
 * choice follows the recommendation. The task opens for input only once the agent has finished its turn (else the
 * engine reports a concurrent change), and a proposal that contradicts the agent's own text is not preset. After the
 * agent (decideCaseAfterAgent) only an explicit proposal is preset; without one the screen says that there is no
 * recommendation.
 */
import { forensics, plateMatches, recommendationText, recommended, views } from './model.js'
import { t } from './i18n.js'
import { $, applyStyles, esc, markRadios, radioKeys } from './ui.js'
import { blocksHtml, loadPhotos, thumbsHtml, viewName } from './view.js'
import { plain } from './path.js'

/** The task may be completed once the newest model call is a plain answer, or 20 s after the task was created. */
export function taskReady(d, nowMs = Date.now()) {
  if (!d.task) return false
  const last = d.agentCalls.at(-1)
  return (!!last && !last.tools.length) || nowMs - new Date(d.task.created).getTime() > 20000
}

/**
 * A reason built only from what the steps found; for settlement what is in order, for review the weightiest open
 * point first: a plate that differs from the policy (always named), pictures that are not real photos, then the
 * forensics (no result, or signs of editing), and only without any of these the views still missing, or a plate that
 * no photo shows readably. Each with what to do before settling.
 */
export function suggestion(choice, d) {
  const v = d.vars
  const fo = forensics(v.forensicsFinding)
  if (choice === 'settle') {
    const parts = []
    if (views(d).every((x) => x.state === 'ok')) parts.push(t('sg_views'))
    if (plateMatches(d) === true) parts.push(t('sg_plate'))
    if (fo?.tone === 'success') parts.push(t('sg_fo'))
    const s = parts.join(', ')
    return s ? `${s.charAt(0).toUpperCase()}${s.slice(1)}.` : ''
  }
  if (choice !== 'review') return ''
  const lead = []
  if (plateMatches(d) === false) lead.push(t('sg_r_plate', { k: v.licensePlate, v: v.caseData?.contractLicensePlate }))
  if (v.photosReal === false || v.photosReal === 'false') lead.push(t('sg_r_not_real'))
  if (fo?.outage) return [...lead, t('sg_r_fo_down')].join(' ')
  if (fo?.tone === 'warning') {
    const p = fo.photos.length ? plain(fo.photos.join(', '), d) : t('fb_any_photo')
    return [...lead, t('sg_r_fo', { p })].join(' ')
  }
  if (lead.length) return [...lead, t('sg_r_tail')].join(' ')
  const vs = views(d)
  const missing = vs.filter((x) => x.state === 'missing').map((x) => viewName(x.name))
  if (missing.length) return t('sg_r_missing', { m: missing.join(', ') })
  if (!v.licensePlate && vs.some((x) => x.state === 'ok')) return t('sg_r_plate_unreadable')
  return ''
}

/**
 * The recommendation the decision starts from: the proposal to preset (settle, review or null) and its block. In the
 * agent's "Decide claim" the tool parameter proposal counts, else its text is read cautiously (recommended). After the
 * agent only an explicit proposal counts: without one, the text is the process model's note that the agent presented
 * nothing (or a text without a direction), shown under "No AI recommendation" and never read for one.
 */
export function recommendationView(d) {
  const afterAgent = d.task?.taskDefinitionKey === 'decideCaseAfterAgent'
  const v = d.vars
  const explicit = String(v.proposal ?? '').trim().toLowerCase()
  if (afterAgent && explicit !== 'settle' && explicit !== 'review') {
    return {
      proposal: null,
      html: `<div class="k-reco none"><div class="k-lead">${esc(t('decide_lead_none'))}</div>` +
        `<p>${esc(plain(v.recommendation, d).trim() || t('decide_none_text'))}</p></div>`
    }
  }
  const r = recommendationText(afterAgent ? explicit : v.proposal, v.recommendation || '')
  // the lead goes into our own words; what is left of the agent's text starts as a sentence
  const text = plain(r.text, d)
  const rest = text ? `${text.charAt(0).toUpperCase()}${text.slice(1)}` : ''
  const proposal = r.contradiction ? null : afterAgent ? explicit : recommended(v.proposal, v.recommendation || '')
  const lead = r.contradiction ? '' : t(proposal === 'review' ? 'decide_lead_review' : proposal === 'settle' ? 'decide_lead_settle' : 'decide_lead_none')
  return {
    proposal,
    html: `<div class="k-reco${r.contradiction ? ' contra' : ''}">` +
      `${afterAgent ? `<div class="k-hint">${esc(t('decide_earlier'))}</div>` : ''}` +
      `${lead ? `<div class="k-lead">${esc(lead)}</div>` : ''}${rest ? `<p>${esc(rest)}</p>` : ''}` +
      `${r.contradiction ? `<p class="k-err">${esc(t('decide_contra'))}</p>` : ''}</div>`
  }
}

/**
 * Draws the decision into el for d.task and returns { update(d) } for the next loads: the panel is drawn once per
 * task, so that a reason being typed survives the polling.
 */
/**
 * Where the reason's text comes from, said in its label: when the choice differs from the agent's recommendation, a
 * request for the claims handler's own reasons; a text suggested from the findings, to be checked; else nothing.
 */
export function reasonOrigin({ choice, proposal, suggested }) {
  if (choice && proposal && choice !== proposal) return { cls: 'warn', text: t('decide_deviate') }
  if (suggested) return { cls: '', text: t('decide_origin') }
  return null
}

/**
 * The reason after a choice: a reason of one's own stays while it has text; an erased one, like a suggested one,
 * becomes the suggestion for the new choice (none when the choice deviates from the recommendation).
 */
export function reasonAfterChoice({ own, text, choice, proposal, suggest }) {
  if (own && String(text || '').trim()) return { text, own: true }
  return { text: choice === proposal || !proposal ? suggest(choice) : '', own: false }
}

/** What happens after the decision: in the agent's "Decide claim" the agent goes on, after the agent the letter follows. */
export const afterDecision = (d) => t(d.task?.taskDefinitionKey === 'decideCaseAfterAgent' ? 'decide_after_letter' : 'decide_after')

/**
 * The decision card as HTML: the title with "The agent never decides on its own.", the recommendation, the findings
 * with the photos, the two options, the reason with where its text comes from, and the bar at the bottom.
 */
export function decisionHtml(d, reco = recommendationView(d)) {
  const proposal = reco.proposal
  const option = (key, title, sub) => `<button type="button" role="radio" class="k-opt" data-choice="${key}">` +
    `<b>${esc(t(title))}</b><small>${esc(t(sub))}</small>${proposal === key ? `<span class="k-tag">${esc(t('decide_badge'))}</span>` : ''}</button>`
  // the AI's "not a real photo" is not among the three findings: it stays a label of its own
  const notReal = d.vars.photosReal === false || d.vars.photosReal === 'false'
  return `<div class="k-card k-decide"><div class="k-card-h"><h3>${esc(t('decide_title'))}</h3><span class="k-hint">${esc(t('decide_never'))}</span></div>${reco.html}` +
    `${notReal ? `<div class="k-chips k-gap"><span class="k-chip bad">${esc(t('photo_not_real'))}</span></div>` : ''}` +
    `<div class="k-evid">${blocksHtml(d)}${thumbsHtml(d)}</div>` +
    `<div class="k-opts" role="radiogroup" aria-label="${esc(t('decide_bar'))}">${option('settle', 'decide_settle', 'decide_settle_sub')}${option('review', 'decide_review', 'decide_review_sub')}</div>` +
    '<p class="k-hint" id="cdHint"></p>' +
    `<label class="k-l" for="cdReason">${esc(t('decide_reason'))} <em class="k-origin" id="cdOrigin"></em></label>` +
    `<textarea id="cdReason" rows="3" placeholder="${esc(t('decide_placeholder'))}"></textarea><div class="k-err" id="cdErr" role="alert"></div>` +
    '<div class="k-actions"><span class="k-hint" id="cdReady"></span><button type="button" class="k-btn" id="cdSend"></button></div></div>' +
    // The same choice and button stay in view at the bottom while the panel's own buttons are scrolled away
    `<div class="k-decide-bar" id="cdBar" hidden><b id="cdBarL">${esc(t('decide_bar'))}</b><div class="k-seg" role="radiogroup" aria-labelledby="cdBarL">` +
    `${['settle', 'review'].map((k) => `<button type="button" role="radio" data-choice="${k}">${esc(t(`decide_${k}`))}</button>`).join('')}` +
    '</div><button type="button" class="k-btn" id="cdSend2"></button></div>'
}

export function decisionPanel(el, { api, d, onDone }) {
  const reco = recommendationView(d)
  const proposal = reco.proposal
  const state = { choice: proposal, text: suggestion(proposal, d), own: false, sending: false, d }

  el.innerHTML = decisionHtml(d, reco)
  applyStyles(el)
  loadPhotos(el, api)
  const mark = () => markRadios(el, (r) => r.dataset.choice === state.choice)
  mark()

  const reason = $('#cdReason', el)
  reason.value = state.text
  const hint = () => {
    $('#cdHint', el).textContent = state.choice && state.choice === proposal && !state.own ? t('decide_preset') : ''
    const origin = reasonOrigin({ choice: state.choice, proposal, suggested: !state.own && !!reason.value.trim() })
    const em = $('#cdOrigin', el)
    em.textContent = origin?.text || ''
    em.className = `k-origin${origin?.cls ? ` ${origin.cls}` : ''}`
  }
  const button = () => {
    const b = $('#cdSend', el)
    const ready = taskReady(state.d)
    const label = state.sending ? t('saving') : t(state.choice === 'settle' ? 'decide_send_settle' : state.choice === 'review' ? 'decide_send_review' : 'decide_send')
    const disabled = state.sending || !ready || !state.choice || !reason.value.trim()
    for (const x of [b, $('#cdSend2', el)]) { x.textContent = label; x.disabled = disabled }
    // until the agent's turn is over, wait; then what the decision sets going
    $('#cdReady', el).textContent = ready ? afterDecision(state.d) : t('decide_wait_turn')
  }
  const pick = (o) => {
    state.choice = o.dataset.choice
    mark()
    const next = reasonAfterChoice({ own: state.own, text: reason.value, choice: state.choice, proposal, suggest: (c) => suggestion(c, state.d) })
    if (next.text !== reason.value) reason.value = next.text
    state.own = next.own
    $('#cdErr', el).textContent = ''
    hint(); button()
  }
  el.onclick = (e) => {
    const o = e.target.closest('[data-choice]')
    if (o) pick(o)
  }
  // the options are a radio group: the arrow keys move the choice, as in a native one
  el.onkeydown = radioKeys(pick)
  reason.oninput = () => { state.own = true; hint(); button() }
  const send = async () => {
    const text = reason.value.trim()
    if (!state.choice) { $('#cdErr', el).textContent = t('decide_pick'); return }
    if (!text) { $('#cdErr', el).textContent = t('decide_need_reason'); return }
    state.sending = true; button()
    try {
      await api.decide(state.d.task, state.choice, text)
      document.body.classList.remove('k-bar-on')
      onDone(state.d.task.id)
    } catch (err) {
      state.sending = false
      $('#cdErr', el).textContent = t('err_save', { m: err.message })
      button()
    }
  }
  $('#cdSend', el).onclick = send
  $('#cdSend2', el).onclick = send
  if (typeof IntersectionObserver === 'function') {
    const bar = $('#cdBar', el)
    // While the bar shows, the page keeps room for it at the bottom, so it covers nothing
    const seen = new IntersectionObserver(([entry]) => {
      const show = bar.isConnected && !entry.isIntersecting
      bar.hidden = !show
      document.body.classList.toggle('k-bar-on', show)
      if (!bar.isConnected) seen.disconnect()
    })
    seen.observe($('.k-actions', el))
  }
  hint(); button()
  return { update(fresh) { state.d = fresh; button() } }
}
