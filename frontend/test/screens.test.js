// The screens' texts and markup taken over from the AI Claims Desk of the showcase: the sign-in and the head, the
// lists, the questions, the claim, the decision, the phone, the result; and that what the claim, the customer and the
// model write is shown as text everywhere. Without engine and browser.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { t } from '../src/i18n.js'
import { agoHtml, askHtml, tickAgo } from '../src/ui.js'
import { headerHtml, signInError } from '../src/top.js'
import { cleanQuestion, cleanResult, inboxClaimHtml, welcomeHtml } from '../src/desk.js'
import { factsHtml, findCardHtml, now, photoFindingHtml, pill, resultHtml } from '../src/view.js'
import { afterDecision, decisionHtml, reasonAfterChoice, reasonOrigin } from '../src/decision.js'
import { phoneScreenHtml, requestBubbleHtml, requestText, statusHtml } from '../src/phone.js'
import { agentHtml } from '../src/agent.js'
import { choicesHtml, drawPath } from '../src/path.js'

const TOOLS = ['checkPhotos', 'requestPhotos', 'decideCase', 'completeScope']
const call = (time, tools, answer = '') => ({
  time, durationMs: 1000, model: 'test', turn: 1, answer, blocked: [], stillRunning: [], finishedSinceLastTurn: [],
  offered: TOOLS, tools: tools.map(([name, args = {}]) => ({ name, args })), tokens: 0, input: ''
})

/** S-2026-0042, the customer sent the overview, the claims handler decided; text is what the claim's fields say. */
function claim(text = {}) {
  return {
    id: 'pi', businessKey: 'CLAIM-1', start: '2026-11-24T09:00:00.000Z', end: '2026-11-24T09:02:12.000Z', state: 'COMPLETED',
    activities: [
      { activityId: 'checkPhotos', startTime: '2026-11-24T09:00:05.000Z', endTime: '2026-11-24T09:00:15.000Z' },
      { activityId: 'requestPhotos', startTime: '2026-11-24T09:00:20.000Z', endTime: '2026-11-24T09:00:55.000Z' },
      { activityId: 'checkPhotos', startTime: '2026-11-24T09:01:00.000Z', endTime: '2026-11-24T09:01:10.000Z' },
      { activityId: 'decideCase', startTime: '2026-11-24T09:01:20.000Z', endTime: '2026-11-24T09:02:00.000Z' }
    ],
    results: [
      { activityId: 'checkPhotos', values: { missingViews: 'Overview, License plate', photoFinding: text.finding || '' } },
      { activityId: 'requestPhotos', endedAt: 'addPhoto', values: { receivedPhoto: 'photo2' } },
      { activityId: 'checkPhotos', values: { missingViews: '', licensePlate: 'MA-CS 2026E', photoFinding: text.finding || '', forensicsFinding: '2 photo(s) checked. No anomalies (simulation).' } },
      { activityId: 'decideCase', values: { decision: 'settle', justification: text.reason || 'Photos complete.' } }
    ],
    agentCalls: [
      call('2026-11-24T09:00:05.000Z', [['checkPhotos', { reason: text.answer || 'First check' }]]),
      call('2026-11-24T09:00:20.000Z', [['requestPhotos', { customerMessage: text.message || 'Please send an overview photo.' }]]),
      call('2026-11-24T09:01:00.000Z', [['checkPhotos', { reason: 'Photo sent in' }]]),
      call('2026-11-24T09:01:20.000Z', [['decideCase', { proposal: 'settle', recommendation: text.recommendation || 'Settlement recommended.' }]]),
      call('2026-11-24T09:02:05.000Z', [['completeScope']]),
      call('2026-11-24T09:02:10.000Z', [], text.answer || 'Released for settlement.')
    ],
    vars: {
      claimNumber: 'S-2026-0042', description: text.description || 'Hit a bollard.',
      caseData: { policyHolder: text.name ?? 'Erika Musterfrau', vehicle: 'VW ID.4', contractLicensePlate: 'MA-CS 2026E' },
      licensePlate: 'MA-CS 2026E', missingViews: '', photoFinding: text.finding || '', forensicsFinding: '2 photo(s) checked. No anomalies (simulation).',
      decision: 'settle', justification: text.reason || 'Photos complete.', proposal: 'settle', recommendation: text.recommendation || 'Settlement recommended.',
      customerLetter: text.letter || 'Dear Erika Musterfrau, …', customerLetterByAi: true, agentOutput: text.answer || 'Released for settlement.',
      customerMessage: text.message || ''
    },
    files: { photo1: { id: 'v1', filename: 's42-detail.jpg' }, photo2: { id: 'v2', filename: 'overview-from-customer.jpg' } },
    task: null, incident: null
  }
}

test('the head: the app name as h1, the "Demo" tag says what is real; Sign out is a button', () => {
  const roles = [{ id: 'control-center', label: 'role_center' }]
  const html = headerHtml({ user: { name: 'Demo' } }, roles, roles[0])
  assert.match(html, /<div class="brand"><h1>AI Claims Desk<\/h1>/)
  assert.match(html, /<span class="k-demo-note" title="Claims system, photo forensics and customer channel are simulations\. Process, AI agent and interface are real\."><span class="k-tag sim">Demo<\/span> /)
  assert.match(html, /<span class="k-sr"> Claims system, photo forensics and customer channel are simulations\. Process, AI agent and interface are real\.<\/span>/)
  assert.match(html, /<button type="button" class="k-link" id="signOut">Sign out<\/button>/)
  assert.doesNotMatch(headerHtml(null, roles, roles[0]), /signOut|<nav/)
})

test('sign-in: only a 401 talks about password and lockout; any other failure is said as it is', () => {
  assert.match(signInError({ status: 401, message: 'You are not signed in any more.' }), /^Sign-in failed\. Check user and password\. .*locks the user/)
  assert.equal(signInError(new TypeError('Failed to fetch')), 'Sign-in failed: Failed to fetch')
  assert.equal(signInError({ status: 503, message: 'The application is not responding right now.' }), 'Sign-in failed: The application is not responding right now.')
  assert.equal(t('si_going'), 'Signing in …')
})

test('the inbox: the claim number on its own line, the button under the text; taking over, again, already handled', () => {
  const c = { claimNumber: 'S-2026-0042', policyHolder: 'Erika Musterfrau', vehicle: 'VW ID.4', contractLicensePlate: 'MA-CS 2026E', photos: 1, description: 'Hit a bollard.' }
  let html = inboxClaimHtml(c)
  assert.match(html, /^<div class="ls-claim"><b class="ls-nr">S-2026-0042<\/b><small>/)
  assert.match(html, /<div class="ls-foot"><small>Photos: 1<\/small><button type="button" class="k-btn" data-take="S-2026-0042">Take over<\/button><\/div><\/div>$/)
  assert.match(inboxClaimHtml(c, { taking: true }), /data-take="S-2026-0042" disabled>Taking over …<\/button>/)
  html = inboxClaimHtml(c, { last: { finished: true, decision: 'review' } })
  assert.match(html, />Run the demo again<\/button>/)
  assert.match(html, /<small class="ls-done">Already handled: handed over for review<\/small>/)
  assert.match(inboxClaimHtml(c, { run: { key: 'k1' } }), /data-go="k1">Go to claim<\/button>/)
})

test('both ends are handed over: "Handed over · settlement" and "Handed over · review", not an open review', () => {
  assert.deepEqual(pill({ finished: true, decision: 'settle' }), { cls: 'ok', text: 'Handed over · settlement', sentence: 'handed over for settlement' })
  assert.deepEqual(pill({ finished: true, decision: 'review' }), { cls: 'ok', text: 'Handed over · review', sentence: 'handed over for review' })
  assert.equal(pill({ task: { taskDefinitionKey: 'decideCase' } }).text, 'Decision open')
})

test('times in the lists tick: "just now" becomes "2 min ago" without drawing the list again', () => {
  const start = '2026-12-01T10:00:00.000Z'
  assert.equal(agoHtml(start, Date.parse('2026-12-01T10:00:20.000Z')), `<time data-ago="${start}" datetime="${start}">just now</time>`)
  const el = { dataset: { ago: start }, textContent: 'just now' }
  tickAgo({ querySelectorAll: () => [el] }, Date.parse('2026-12-01T10:02:10.000Z'))
  assert.equal(el.textContent, '2 min ago')
  assert.equal(agoHtml(''), '')
})

test('removing completed claims: one or more, and those that could not be removed are said', () => {
  assert.equal(cleanQuestion(1), 'Delete 1 completed claim with its history? Running claims stay.')
  assert.equal(cleanQuestion(3), 'Delete 3 completed claims with their history? Running claims stay.')
  assert.deepEqual(cleanResult({ removed: 1, failed: 0 }), { note: '1 completed claim removed with its history.', failed: false })
  assert.deepEqual(cleanResult({ removed: 2, failed: 0 }), { note: '2 completed claims removed with their history.', failed: false })
  assert.deepEqual(cleanResult({ removed: 2, failed: 1 }), { note: '2 removed, 1 not removed. Please try again; they can also be deleted over the REST API.', failed: true })
  // after a claim was removed in its own view, the list says so
  assert.equal(t('ls_removed', { n: 'S-2026-0042' }), 'Claim S-2026-0042 removed with its history; it can be taken over again.')
  assert.equal(t('ls_canceled', { n: 'S-2026-0042' }), 'Claim S-2026-0042 canceled and removed with its history; it can be taken over again.')
})

test('questions name what their buttons do; a takeover on hold can be resumed and changes nothing in the claims system', () => {
  assert.match(askHtml(t('ls_delete_q')), /data-ask="no">Keep<\/button><button type="button" class="k-btn" data-ask="yes">Delete<\/button>/)
  assert.match(askHtml(t('cancel_q'), { no: t('ask_keep_running'), yes: t('ask_cancel_delete') }), />Keep running<\/button>.*>Cancel and delete<\/button>/)
  assert.match(t('tk_hold'), /resume it over the REST API \(set the retries of the failed job\).*Nothing changes in the claims system\.$/)
})

test('the empty control center: a short welcome with four steps', () => {
  const html = welcomeHtml()
  assert.match(html, /^<section class="k-card wl"><h2>Handle claims with an AI agent<\/h2><p>/)
  assert.deepEqual([...html.matchAll(/<b>([^<]+)<\/b><small>([^<]+)<\/small>/g)].map((m) => m[1]), ['Take over', 'AI check', 'Customer', 'Decision'])
})

test('"Now" names the views the customer is asked for', () => {
  const d = claim()
  Object.assign(d, { end: null, state: 'ACTIVE', task: { id: 't', taskDefinitionKey: 'requestPhotos' } })
  d.vars.views = 'Overview, License plate'
  assert.equal(now(d).text, 'Waiting for a photo from the customer: overview, license plate')
  d.vars.views = ''
  assert.equal(now(d).text, 'Waiting for a photo from the customer')
})

test('the decision: the agent never decides on its own, where the reason comes from, an erased reason comes back', () => {
  const d = claim()
  Object.assign(d, { end: null, state: 'ACTIVE', task: { id: 't', taskDefinitionKey: 'decideCase', created: '2026-11-24T09:01:20.000Z' } })
  const html = decisionHtml(d)
  assert.match(html, /<div class="k-card-h"><h3>Decide the claim<\/h3><span class="k-hint">The agent never decides on its own\.<\/span><\/div>/)
  assert.match(html, /<label class="k-l" for="cdReason">Reason <em class="k-origin" id="cdOrigin"><\/em><\/label><textarea id="cdReason" rows="3" placeholder="Briefly, for the file"><\/textarea>/)
  assert.deepEqual(reasonOrigin({ choice: 'settle', proposal: 'settle', suggested: true }), { cls: '', text: 'Suggested from the findings – please check' })
  assert.deepEqual(reasonOrigin({ choice: 'review', proposal: 'settle', suggested: false }), { cls: 'warn', text: 'You differ from the recommendation – please give your reasons' })
  assert.equal(reasonOrigin({ choice: 'settle', proposal: 'settle', suggested: false }), null)
  const suggest = (c) => `suggested for ${c}`
  // one's own text stays; erased, the suggestion comes back; against the recommendation nothing is suggested
  assert.deepEqual(reasonAfterChoice({ own: true, text: 'Mine.', choice: 'review', proposal: 'settle', suggest }), { text: 'Mine.', own: true })
  assert.deepEqual(reasonAfterChoice({ own: true, text: '  ', choice: 'settle', proposal: 'settle', suggest }), { text: 'suggested for settle', own: false })
  assert.deepEqual(reasonAfterChoice({ own: true, text: '', choice: 'review', proposal: 'settle', suggest }), { text: '', own: false })
  assert.deepEqual(reasonAfterChoice({ own: false, text: 'x', choice: 'review', proposal: null, suggest }), { text: 'suggested for review', own: false })
  // what follows the decision
  assert.equal(afterDecision(d), 'The agent then writes the file note and hands over the claim.')
  assert.equal(afterDecision({ task: { taskDefinitionKey: 'decideCaseAfterAgent' } }), 'Then the AI writes the letter to the customer.')
})

test('findings: the model\'s photo finding stays when a view is missing; the PDF is a button with a place for its error', () => {
  const d = claim({ finding: 'Only a close-up of the front left.' })
  d.results = d.results.slice(0, 1)
  d.files.claimReport = { id: 'r' }
  let html = findCardHtml(d)
  assert.match(html, /<blockquote class="cv-words cv-ai"><span>The language model’s photo finding<\/span>Only a close-up of the front left\.<\/blockquote>/)
  assert.match(html, /<button type="button" class="k-link" id="cvPdf"><svg[^]*?<\/svg> Claim report \(PDF\)<\/button><\/div><p class="k-err" id="cvPdfErr" role="alert"><\/p>$/)
  assert.equal(t('err_pdf', { m: 'Not found' }), 'The claim report could not be loaded: Not found')
  // with all views the finding is the detail of "All views present": not twice
  const all = claim({ finding: 'Overview, plate and damage are visible.' })
  html = findCardHtml(all)
  assert.equal((html.match(/Overview, plate and damage are visible\./g) || []).length, 1)
  assert.equal(photoFindingHtml(all), '')
})

test('the phone: "Hello there," without a name, a request that always says something, samples that say what happens', () => {
  const d = claim({ name: '' })
  assert.match(phoneScreenHtml(d, ''), /<div class="ph-hello">Hello there,<\/div>/)
  assert.match(phoneScreenHtml(claim(), ''), /<div class="ph-hello">Hello Erika Musterfrau,<\/div>/)
  assert.equal(requestText({ customerMessage: 'Please send the overview.' }), 'Please send the overview.')
  assert.equal(requestText({ views: 'Overview' }), 'Please send one more photo: Overview')
  assert.equal(requestText({}), 'Please send one more photo.')
  assert.deepEqual(['fh_original_e', 'fh_edited_e', 'fh_blurred_e'].map((k) => t(k)),
    ['plate as on the policy, the forensics find nothing', 'another plate, the forensics report signs of editing', 'plate not readable, the agent asks again'])
  assert.equal(t('fh_own_name', { n: 'my-car.jpg' }), 'Own photo: my-car.jpg')
})

test('errors name what failed; actions are buttons, not links to "#"', () => {
  assert.deepEqual(['err_take', 'err_save', 'err_send', 'err_cancel', 'err_remove', 'err_clean'].map((k) => t(k, { m: 'x' })),
    ['Takeover failed: x', 'Saving failed: x', 'Sending failed: x', 'Canceling failed: x', 'Removing failed: x', 'Clean-up failed: x'])
  const dir = new URL('../src/', import.meta.url)
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).concat(fs.readdirSync(new URL('forms/', dir)).map((f) => `forms/${f}`))
  for (const f of files) {
    const src = fs.readFileSync(new URL(f, dir), 'utf8')
    assert.doesNotMatch(src, /href="#"/, f)
    assert.doesNotMatch(src, /t\('err',/, f)
  }
})

test('what the claim, the customer and the model write is shown as text, never as markup', () => {
  const evil = '<script>alert(1)</script><img src=x onerror=alert(2)>'
  const d = claim({ description: evil, name: evil, finding: evil, letter: evil, answer: evil, recommendation: evil, reason: evil, message: evil })
  d.results = d.results.slice(0, 1).concat(d.results.slice(1))
  const live = /<script|<img src=x/i
  const escaped = '&lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=alert(2)&gt;'
  const running = { ...d, end: null, state: 'ACTIVE', task: { id: 't', taskDefinitionKey: 'decideCase', created: '2026-11-24T09:01:20.000Z' } }
  // the steps of the path with the step of the agent's answer open, and with the letter open
  const path = (node) => { const el = { innerHTML: '', onclick: null, querySelectorAll: () => [] }; drawPath(el, d, { view: 'steps', node, pinned: true, raw: true }); return el.innerHTML }
  const drawn = {
    findings: findCardHtml(d),
    'findings, a view missing': findCardHtml({ ...d, results: d.results.slice(0, 1) }),
    head: factsHtml(d),
    decision: decisionHtml(running),
    phone: phoneScreenHtml(d, statusHtml(d)),
    'phone, the request': phoneScreenHtml(running, requestBubbleHtml(running.vars)),
    result: resultHtml(d),
    'path, the first check': path(0),
    'path, the file note': path(6),
    'path, the letter': path(7),
    choices: choicesHtml(d),
    panel: agentHtml(d)
  }
  for (const [where, html] of Object.entries(drawn)) assert.doesNotMatch(html, live, where)
  assert.match(drawn['path, the letter'], /<div class="k-pane"><div class="k-pane-h"><b>Letter to the customer<\/b>/)
  assert.match(drawn['path, the file note'], /<div class="k-pane"><div class="k-pane-h"><b>Agent’s file note<\/b>/)
  for (const where of ['findings', 'findings, a view missing', 'head', 'decision', 'phone', 'phone, the request', 'result', 'path, the first check',
    'path, the file note', 'path, the letter', 'choices']) {
    assert.ok(drawn[where].includes(escaped), `${where}: the text is shown escaped`)
  }
})
