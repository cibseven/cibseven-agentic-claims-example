/*
 * What a person reads about a claim, in the page's language: its head as labeled facts, where it stands now (and who
 * works for how long), the five stages with a caption each, the findings (as labels, and as the decision's three
 * blocks), the photos with the AI's boxes, large and small, and the result of a finished claim. The logic comes from
 * model.js (status, stations, views, plate, forensics, boxes); only the words and the look are ours.
 */
import { DECISION_TASKS, damageBoxes, forensics, listView, photos, plateMatches, stations, status, views } from './model.js'
import { t } from './i18n.js'
import { $, $$, applyStyles, between, dateTime, day, esc, glyph } from './ui.js'
import { plain } from './path.js'

const inst = (d, id) => d.activities.filter((a) => a.activityId === id)
  .sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)))

/**
 * Short status for the list: text and color of the pill, and the same in a sentence. Both ends are handed over (the
 * work goes on in the claims system), so review reads "Handed over · review", not like an open task.
 */
export function pill(c) {
  const key = status(c).key
  const map = {
    takeover: ['run', 'short_takeover'], ai: ['run', 'short_ai'], customer: ['warn', 'short_wait_photo'],
    decision: ['warn', 'short_decision'], settled: ['ok', 'short_settled', 'short_settled_s'], review: ['ok', 'short_review', 'short_review_s'],
    canceled: ['', 'short_canceled'], incident: ['bad', 'short_incident']
  }
  const [cls, text, sentence] = map[key] || ['run', 'short_ai']
  return { cls, text: t(text), sentence: t(sentence || text) }
}

/** An incident as a plain sentence; the technical message stays for the fold. */
export function incidentText(i) {
  const message = String(i?.incidentMessage || '')
  const step = i?.activityId || ''
  if (step === 'readClaim' && /HTTP 404/.test(message)) return t('inc_claim_unknown')
  if (/HTCL-02007|Unable to execute HTTP request|Connection refused/i.test(message)) {
    if (step === 'imageForensics') return t('inc_fo')
    if (step === 'readClaim') return t('inc_claims_system')
    return t('inc_ext', { s: step })
  }
  if (['checkViews', 'markDamage', 'claimAgent', 'writeCustomerLetter'].includes(step)) return t('inc_model')
  return t('inc_other', { s: step })
}

/** The latest point in time of the history: from there on the agent works on its next step. */
function lastEvent(d) {
  const times = [d.start, ...d.activities.flatMap((a) => [a.startTime, a.endTime]), ...d.agentCalls.map((c) => c.time)].filter(Boolean)
  return times.reduce((a, b) => (new Date(b) > new Date(a) ? b : a), d.start)
}

/** What the AI is doing while nobody else is asked: the text, who works (model, forensics, check rule) and since when. */
function working(d) {
  const checks = inst(d, 'checkPhotos')
  const done = d.results.filter((r) => r.activityId === 'checkPhotos').length
  const current = checks.length > done ? checks.filter((c) => !c.endTime).at(-1) : null
  if (current) return { text: t(checks.length > 1 ? 'st_photo_sent' : 'st_photos'), who: t('who_check'), since: current.startTime }
  const since = lastEvent(d)
  const letter = inst(d, 'writeCustomerLetter').at(-1)
  if (letter || inst(d, 'claimAgent').some((a) => a.endTime)) return { text: t('st_letter'), who: t('who_letter'), since: letter?.startTime || since }
  if (inst(d, 'decideCase').some((a) => a.endTime)) return { text: t('st_note'), who: t('who_model'), since }
  if (!d.agentCalls.length) return { text: t('st_first'), who: t('who_model'), since }
  return { text: t('st_next'), who: t('who_model'), since }
}

/** The small line under a working "now": who works and for how long ("Language model · 12 s"). */
export function nowSub(n, nowMs = Date.now()) {
  return [n.who, n.since ? between(n.since, null, nowMs) : ''].filter(Boolean).join(' · ')
}

/**
 * Where the claim stands: kind (run, warn, ok, bad, off), the sentence and the small line under it (sub). While the AI
 * works also who works and since when (the line under it ticks).
 */
export function now(d, nowMs = Date.now()) {
  const key = status(listView(d)).key
  if (key === 'incident') return { kind: 'bad', text: incidentText(d.incident), sub: t('inc_wait') }
  if (key === 'customer') {
    // the views the agent asked for, as the tool's input names them ("Overview, License plate")
    const asked = String(d.vars.views || '').split(',').map((x) => x.trim()).filter(Boolean).map(viewName).join(', ')
    return { kind: 'warn', text: asked ? t('st_wait_views', { v: asked }) : t('st_wait_photo'), sub: t('sub_customer') }
  }
  if (key === 'decision') {
    return { kind: 'warn', text: t(d.task?.taskDefinitionKey === 'decideCaseAfterAgent' ? 'st_after_agent' : 'st_decision'), sub: t('sub_decision') }
  }
  if (key === 'settled') return { kind: 'ok', text: t('st_settled') }
  if (key === 'review') return { kind: 'ok', text: t('st_review') }
  if (key === 'canceled') return { kind: 'off', text: t('st_canceled') }
  const w = working(d)
  return { kind: 'run', ...w, sub: nowSub(w, nowMs) }
}

/**
 * The "now" line. While the AI works: the sentence with dots that move (still with prefers-reduced-motion), who works
 * and for how long; the seconds are hidden from screen readers, so the line around it (a live region) is not read out
 * every second. Otherwise "Now", the sentence and what is to do.
 */
export function nowHtml(n, nowMs = Date.now()) {
  if (n.kind === 'run') {
    const since = n.since ? `${n.who ? ' · ' : ''}${between(n.since, null, nowMs)}` : ''
    return `<div class="k-now run"><span class="k-ring"></span><div><span class="k-now-t">${esc(n.text)}` +
      '<span class="k-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span></span>' +
      `<small>${esc(n.who || '')}<span class="k-now-since" aria-hidden="true">${esc(since)}</span></small></div></div>`
  }
  const dot = n.kind === 'ok' ? 'k-dot' : `k-dot ${n.kind}`
  return `<div class="k-now ${n.kind}"><span class="${dot}"></span><div><span class="k-now-l">${esc(t('now_label'))}</span>` +
    `<span class="k-now-t">${esc(n.text)}</span>${n.sub ? `<small>${esc(n.sub)}</small>` : ''}</div></div>`
}

/** How long the claim has been handled, or took: from its takeover to its end, or until now. */
export const handlingTime = (d, nowMs = Date.now()) => between(d.start, d.end || null, nowMs)

/**
 * The claim's head as labeled facts: the claim number above, the policy holder and the vehicle as the title, then the
 * date of damage, the place, the plate on the policy and the handling time (#cvTime, which ticks).
 */
export function factsHtml(d, nowMs = Date.now()) {
  const v = d.vars
  const c = v.caseData || {}
  const fact = (key, value, cls = '', why = '') => `<div${why ? ` title="${esc(t(why))}"` : ''}><dt>${esc(t(key))}</dt>` +
    `<dd${cls ? ` class="${cls}"` : ''}>${value}</dd></div>`
  return `${v.claimNumber ? `<div class="cv-eyebrow">${esc(t('cv_claim', { n: v.claimNumber }))}</div>` : ''}` +
    `<h2 class="cv-title">${esc(c.policyHolder || t('new_claim'))}${c.vehicle ? `<span class="cv-car"> · ${esc(c.vehicle)}</span>` : ''}</h2>` +
    `<dl class="cv-dl">${fact('cv_date', esc(day(c.damageDate) || '–'))}${fact('cv_place', esc(c.damageLocation || '–'))}` +
    `${fact('cv_plate', esc(c.contractLicensePlate || '–'), 'cv-plate')}` +
    // the handling time includes the waiting for the customer and the claims handler: said in its tooltip
    `${fact('cv_time', `<span id="cvTime">${esc(handlingTime(d, nowMs))}</span><span class="k-sr"> (${esc(t('cv_time_why'))})</span>`, 'cv-num', 'cv_time_why')}</dl>`
}

/** Where the claim lives in the engine: its business key, the process instance in the tooltip. */
export function refHtml(d) {
  return `<span class="cv-ref" title="${esc(t('cv_instance', { id: d.id }))}">${esc(d.businessKey ? t('cv_key', { k: d.businessKey }) : t('cv_instance', { id: d.id }))}</span>`
}

/**
 * The result of a finished claim in one card: the decision with its date and the claims handler's reason as a quote,
 * then the agent's file note, then the letter to the customer with how it was written and that it is not sent here.
 */
export function resultHtml(d) {
  const v = d.vars
  if (!d.end || !v.decision) return ''
  const settle = v.decision === 'settle'
  const byAi = v.customerLetterByAi === true || v.customerLetterByAi === 'true'
  const name = v.caseData?.policyHolder
  return `<section class="k-card cv-result ${settle ? 'ok' : 'warn'}" aria-label="${esc(t('res_title'))}">` +
    `<div class="cv-result-h"><h3 class="cv-result-t">${glyph(settle ? 'completeScope' : 'checkPhotos')}${esc(t(settle ? 'st_settled' : 'st_review'))}</h3>` +
    `<span class="k-hint">${esc(dateTime(d.end))}</span></div>` +
    `${v.justification ? `<blockquote class="cv-reason"><span>${esc(t('res_reason'))}</span>“${esc(v.justification)}”</blockquote>` : ''}` +
    `${v.agentOutput ? `<div class="cv-doc"><div class="cv-doc-h">${glyph('answer')}${esc(t('res_note'))}</div><p>${esc(plain(v.agentOutput, d))}</p></div>` : ''}` +
    `${v.customerLetter ? `<div class="cv-doc"><div class="cv-doc-h">${glyph('letter')}<span>${esc(name ? t('res_letter', { n: name }) : t('flow_letter'))}</span>` +
      `<span class="k-tag${byAi ? ' ai' : ''}" title="${esc(t(byAi ? 'ls_letter_ai' : 'res_std_why'))}">${esc(t(byAi ? 'res_ai' : 'res_std'))}</span></div>` +
      // under a standard letter: what the rule did not let through
      `<div class="k-letter">${esc(v.customerLetter)}</div><p class="k-hint">${esc(t(byAi ? 'res_rule' : 'res_std_why'))}</p></div>` : ''}</section>`
}

/** The language model's photo finding, when no label above already shows it (as when a view is missing). */
export function photoFindingHtml(d, list = findings(d)) {
  const text = plain(d.vars.photoFinding || '', d)
  if (!text.trim() || (list || []).some((f) => f.detail === text)) return ''
  return `<blockquote class="cv-words cv-ai"><span>${esc(t('photo_finding'))}</span>${esc(text)}</blockquote>`
}

/** The findings card without its behavior: the labels with what each rests on, the customer's words, the photos. */
export function findCardHtml(d, setup = '') {
  const v = d.vars
  const list = findings(d)
  return (list
    ? `<ul class="cv-facts">${list.map((f) => `<li>${chipsHtml([f])}<span>${esc(f.detail)}</span></li>`).join('')}</ul>`
    : `<div class="k-chips k-gap"><span class="k-hint">${esc(t('ls_no_check'))}</span></div>`) +
    photoFindingHtml(d, list) +
    `${v.description ? `<blockquote class="cv-words"><span>${esc(t('customer_words'))}</span>${esc(v.description)}</blockquote>` : ''}` +
    `<div class="k-photos">${photosHtml(d)}</div>${setup}` +
    `<div class="k-legend">${String(v.damageBoxes || '').includes('"sure"') ? `<span><i></i>${esc(t('legend_sure'))}</span><span><i class="u"></i>${esc(t('legend_unsure'))}</span>` : ''}` +
    `<span>${esc(t('legend_approx'))}</span>` +
    `${d.files.claimReport ? `<button type="button" class="k-link" id="cvPdf">${glyph('doc')} ${esc(t('report_pdf'))}</button>` : ''}</div>` +
    '<p class="k-err" id="cvPdfErr" role="alert"></p>'
}

/** The caption under a stage: where the claim came from, how many checks, what the customer did, how it ended. */
export function stepCaption(s) {
  if (s.key === 'received') return t(s.from === 'system' ? 'sc_system' : 'sc_claim')
  if (s.key === 'ai') return s.checks ? t(s.checks === 1 ? 'sc_check' : 'sc_checks', { n: s.checks }) : t(s.agentEnded ? 'sc_no_check' : 'sc_photos')
  if (s.key === 'customer') {
    if (s.asked) return s.result ? t(`sc_c_${s.result}`) : t('sc_requested')
    return s.state === 'skipped' ? t(s.handedOver ? 'sc_not_needed' : 'sc_not_asked') : t('sc_if_needed')
  }
  if (s.key === 'decision') return t('sc_handler')
  if (s.key === 'end') return t(s.outcome ? `sc_${s.outcome}` : 'sc_note_letter')
  return ''
}

/** The five stages: a check mark when done, else the number; the name and a caption under each. */
export function stepsHtml(d) {
  const labels = t('steps').split('|')
  const word = { done: 'step_done', active: 'step_now', skipped: 'step_skip' }
  return `<ol class="k-steps" aria-label="${esc(t('steps_label'))}">${stations(d).map((s, i) => {
    const cls = s.state === 'done' ? 'done' : s.state === 'active' ? 'now' : s.state === 'skipped' ? 'skip' : ''
    const mark = s.state === 'done' ? glyph('completeScope') : `${i + 1}`
    return `<li${cls ? ` class="${cls}"` : ''}${s.state === 'active' ? ' aria-current="step"' : ''}><span class="k-step-dot" aria-hidden="true">${mark}</span>` +
      `<span class="k-step-t"><b>${esc(labels[i] || '')}</b><small>${esc(stepCaption(s))}</small>` +
      `${word[s.state] ? `<span class="k-sr"> (${esc(t(word[s.state]))})</span>` : ''}</span></li>`
  }).join('')}</ol>`
}

const VIEW_KEY = { Overview: 'view_overview', 'License plate': 'view_plate', 'Damage detail': 'view_detail' }
/** A view as the photo check names it (Overview, License plate, Damage detail), in the page's words. */
export const viewName = (name) => t(VIEW_KEY[name] || name)
const cap = (s) => (s ? `${s.charAt(0).toUpperCase()}${s.slice(1)}` : s)

/** The photos the forensics flag, in words ("overview photo"); "photo" when the finding names none. */
const flaggedWords = (fo, d) => (fo.photos.length ? plain(fo.photos.join(', '), d) : t('fb_any_photo'))

/**
 * The three findings at a glance: the views present (and which came in later), the license plate read on the photos
 * against the one on the policy, the image forensics (simulated when its finding says so). checked: after the first
 * photo check.
 */
export function evidence(d) {
  const vs = views(d)
  const finding = String(d.vars.forensicsFinding || '')
  return {
    checked: !vs.every((x) => x.state === 'pending'),
    views: vs,
    present: vs.filter((x) => x.state === 'ok').length,
    plate: { read: d.vars.licensePlate || '', policy: d.vars.caseData?.contractLicensePlate || '', match: plateMatches(d) },
    forensics: forensics(finding),
    simulated: /simulation/i.test(finding)
  }
}

/** The three findings as blocks: views "3/3" with "sent in", the plate drawn as a license plate, the forensics. */
export function blocksHtml(d) {
  const e = evidence(d)
  const icon = { ok: 'completeScope', missing: 'alert', pending: 'clock' }
  const viewsBlock = `<div class="k-fb"><div class="k-fb-l">${esc(t('fb_views'))}${e.checked ? ` <b>${e.present}/${e.views.length}</b>` : ''}</div>` +
    `<ul class="k-views">${e.views.map((v) => `<li class="${v.state}">${glyph(icon[v.state])}<span>${esc(cap(viewName(v.name)))}</span>` +
      `${v.sentIn ? `<em>${esc(t('fb_sent_in'))}</em>` : v.state === 'missing' ? `<em>${esc(t('fb_missing'))}</em>` : ''}</li>`).join('')}</ul></div>`
  const p = e.plate
  const versus = p.match === true ? `<span class="k-chip ok">${glyph('completeScope')}${esc(t('fb_plate_ok'))}</span>`
    : p.match === false ? `<span class="k-chip bad">${glyph('alert')}${esc(t('fb_plate_bad', { v: p.policy }))}</span>` : ''
  const plateBlock = `<div class="k-fb"><div class="k-fb-l">${esc(t('fb_plate'))}</div>` +
    (p.read ? `<span class="k-plate">${esc(p.read)}</span>${versus}` : `<span class="k-hint">${esc(t(e.checked ? 'fb_plate_none' : 'fb_pending'))}</span>`) + '</div>'
  const fo = e.forensics
  const result = !fo ? `<span class="k-hint">${esc(t(e.checked ? 'fb_fo_running' : 'fb_pending'))}</span>`
    : fo.outage ? `<span class="k-chip warn">${glyph('alert')}${esc(t('fb_fo_down'))}</span>`
      : fo.tone === 'warning' ? `<span class="k-chip bad">${glyph('alert')}${esc(t('fb_fo_bad', { p: flaggedWords(fo, d) }))}</span>`
        : `<span class="k-chip ok">${glyph('shield')}${esc(t('fb_fo_ok'))}</span>`
  const foBlock = `<div class="k-fb"><div class="k-fb-l">${esc(t('fb_fo'))}${e.simulated ? ` <span class="k-tag sim">${esc(t('fb_sim'))}</span>` : ''}</div>${result}</div>`
  return `<div class="k-fblocks">${viewsBlock}${plateBlock}${foBlock}</div>`
}

/** The findings as chips; null before the first photo check. */
export function findings(d) {
  const v = d.vars
  const vs = views(d)
  if (vs.every((x) => x.state === 'pending')) return null
  const out = []
  const notReal = v.photosReal === false || v.photosReal === 'false'
  // A drawing, a rendering, a generated image instead of a photo (only when the photo check reports it); the
  // language model's own words on the photos go with it, otherwise with the views
  if (notReal) out.push({ cls: 'bad', text: t('photo_not_real'), detail: plain(v.photoFinding, d) })
  const missing = vs.filter((x) => x.state === 'missing').map((x) => x.name)
  out.push(missing.length
    ? { cls: 'warn', text: t('missing', { m: missing.map(viewName).join(', ') }), detail: t('missing_why') }
    : { cls: 'ok', text: t('all_views'), detail: notReal ? t('all_views_why') : plain(v.photoFinding, d) || t('all_views_why') })
  const plate = plateMatches(d)
  const policyPlate = v.caseData?.contractLicensePlate || ''
  if (v.licensePlate) {
    const detail = t('plate_why', { k: v.licensePlate, v: policyPlate })
    out.push(plate === false
      ? { cls: 'bad', text: t('plate_bad', { k: v.licensePlate, v: policyPlate }), detail }
      : { cls: 'ok', text: t('plate_ok', { k: v.licensePlate }), detail })
  } else if (!missing.includes('License plate')) out.push({ cls: 'warn', text: t('plate_unreadable'), detail: t('plate_unreadable_why') })
  const fo = forensics(v.forensicsFinding)
  if (!fo) out.push({ cls: '', text: t('fo_running'), detail: '' })
  else if (fo.outage) out.push({ cls: 'warn', text: t('fo_down'), detail: t('fo_down_why') })
  else out.push({ cls: fo.tone === 'warning' ? 'bad' : 'ok', text: t(fo.tone === 'warning' ? 'fo_bad' : 'fo_ok'), detail: plain(v.forensicsFinding, d) })
  return out
}

export function chipsHtml(list) {
  return (list || []).map((c) => `<span class="k-chip ${c.cls}">${esc(c.text)}</span>`).join('')
}

/**
 * The photos with the AI's boxes: green = sure, amber dashed = unsure (when the model says so), a red frame with a mark
 * where the forensics see editing or the AI sees no real photo. Files load once per variable; a click, Enter or Space
 * enlarges (each frame is a button for the keyboard and screen readers).
 */
export function photosHtml(d) {
  const list = photos(d)
  if (!list.length) return ''
  const boxes = damageBoxes(d)
  const marksOf = photoMarks(d)
  return list.map((p) => {
    const marks = marksOf(p)
    const mine = boxes[p.name] || []
    const parts = mine.map((b) => `${b.nr} ${esc(b.part.split('(')[0].trim())}${b.sure === false ? ` (${esc(t('unsure'))})` : ''}`).join(' · ')
    const kind = t(`ph_${p.kind}`)
    return `<div><div class="k-photo${marks.length ? ' flag' : ''}" data-photo="${esc(p.name)}" data-file="${esc(p.id)}" data-alt="${esc(kind)}" ` +
      `role="button" tabindex="0" aria-label="${esc(t('zoom_open', { p: kind }))}">` +
      `<span class="k-skel"></span>${boxesHtml(mine)}${flagsHtml(marks)}</div>` +
      `<div class="k-cap"><b>${esc(kind)} · ${esc(t(p.sentIn ? 'photo_sent' : 'photo_initial'))}</b>` +
      `<span>${parts || esc(d.vars.damageBoxes ? t('no_boxes') : '')}</span></div></div>`
  }).join('')
}

/**
 * The marks of a photo: "signs of editing" where the forensics flag it; "not a real photo" on every photo when the
 * AI's photo check, which judges the claim's photos together, finds no real photos.
 */
function photoMarks(d) {
  const flagged = new Set(forensics(d.vars.forensicsFinding)?.photos || [])
  const notReal = d.vars.photosReal === false || d.vars.photosReal === 'false'
  return (p) => [flagged.has(p.name) && t('flag'), notReal && t('flag_not_real')].filter(Boolean)
}

const boxesHtml = (list) => list.map((b) => `<div class="k-box${b.sure === false ? ' unsure' : ''}" data-box="${b.x},${b.y},${b.w},${b.h}" title="${esc(b.part)}"><span>${b.nr}</span></div>`).join('')
const flagsHtml = (marks) => (marks.length ? `<span class="k-flags">${marks.map((m) => `<em class="k-flag">${esc(m)}</em>`).join('')}</span>` : '')

/**
 * The photos small, beside the findings of the decision: each one opens the photo dialog (loadPhotos), a marked one
 * has a badge and its marks in its name; the dialog shows it with the AI's boxes and the marks written out.
 */
export function thumbsHtml(d) {
  const list = photos(d)
  if (!list.length) return ''
  const boxes = damageBoxes(d)
  const marksOf = photoMarks(d)
  return `<div class="k-thumbs" role="group" aria-label="${esc(t('fb_photos'))}">${list.map((p) => {
    const marks = marksOf(p)
    const name = [t(`ph_${p.kind}`), ...marks].join(' · ')
    return `<div class="k-photo k-thumb${marks.length ? ' flag' : ''}" data-photo="${esc(p.name)}" data-file="${esc(p.id)}" data-alt="${esc(t(`ph_${p.kind}`))}" ` +
      `role="button" tabindex="0" aria-label="${esc(t('zoom_open', { p: name }))}" title="${esc(name)}">` +
      `<span class="k-skel"></span>${boxesHtml(boxes[p.name] || [])}${flagsHtml(marks)}` +
      `${marks.length ? `<span class="k-thumb-m" aria-hidden="true">${glyph('alert')}</span>` : ''}</div>`
  }).join('')}</div>`
}

/** Enter and Space act on an element with role="button", as on a button. */
const pressed = (e) => e.key === 'Enter' || e.key === ' '

/** Loads the photos of photosHtml into their frames and makes them enlarge on click, Enter or Space. */
export function loadPhotos(root, api) {
  $$('.k-photo[data-file]', root).forEach((frame) => {
    api.file(frame.dataset.file).then((url) => {
      const img = frame.ownerDocument.createElement('img')
      img.src = url
      img.alt = frame.dataset.alt || frame.dataset.photo
      const skel = $('.k-skel', frame)
      if (skel) skel.replaceWith(img)
      else frame.prepend(img)
    }).catch(() => {})
    frame.onclick = () => openZoom(frame)
    frame.onkeydown = (e) => { if (pressed(e)) { e.preventDefault(); openZoom(frame) } }
  })
}

/**
 * The photo enlarged as a modal dialog over the page. The focus moves to its close button and stays in the dialog;
 * Esc, Enter, Space, the button or a click anywhere close it, and the focus returns to the photo.
 */
export function openZoom(frame) {
  const doc = frame.ownerDocument
  const zoom = doc.createElement('div')
  zoom.className = 'k-zoom'
  zoom.setAttribute('role', 'dialog')
  zoom.setAttribute('aria-modal', 'true')
  zoom.setAttribute('aria-label', frame.dataset.alt || frame.dataset.photo || '')
  // the copy is a picture, not a second button
  const big = frame.cloneNode(true)
  for (const a of ['role', 'tabindex', 'aria-label']) big.removeAttribute(a)
  zoom.appendChild(big)
  const close = doc.createElement('button')
  close.type = 'button'
  close.className = 'k-zoom-x'
  close.setAttribute('aria-label', t('zoom_close'))
  close.textContent = '×'
  zoom.appendChild(close)
  applyStyles(zoom)
  const shut = () => {
    zoom.remove()
    // the photos may have been drawn again meanwhile: then the same photo in its new frame gets the focus
    const back = frame.isConnected === false ? doc.querySelector?.(`.k-photo[data-photo="${frame.dataset.photo}"]`) : frame
    ;(back || frame).focus()
  }
  zoom.onclick = shut
  zoom.onkeydown = (e) => {
    if (e.key === 'Escape' || pressed(e)) { e.preventDefault(); e.stopPropagation(); shut() } else if (e.key === 'Tab') e.preventDefault()
  }
  ;(frame.closest('.claims') || doc.body).appendChild(zoom)
  close.focus()
  return zoom
}

export const isDecisionTask = (task) => DECISION_TASKS.includes(task?.taskDefinitionKey)
