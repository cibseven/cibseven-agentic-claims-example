// Unit tests of the screens' own modules (texts, times, agent's path, decision, findings, "now" line, the enlarged
// photo, questions on the page), without engine and without browser: where a module touches the DOM, a small fake of
// it stands in. The logic they build on (model.js) has its own tests in model.test.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allTexts, t } from '../src/i18n.js'
import { askHtml, between, dateTime, day, dur, loadErrorHtml, markRadios, radioKeys, radioStep, secs } from '../src/ui.js'
import { choicesHtml, curve, drawPath, firstSentence, pathItems, plain } from '../src/path.js'
import { recommendationView, suggestion, taskReady } from '../src/decision.js'
import {
  blocksHtml, evidence, factsHtml, findings, incidentText, loadPhotos, now, nowHtml, nowSub, openZoom, photosHtml, refHtml, resultHtml, stepCaption,
  stepsHtml, thumbsHtml
} from '../src/view.js'
import { agentHtml, panelRows } from '../src/agent.js'
import { uploadName } from '../src/samples.js'

/** Just enough of a DOM for the enlarged photo: elements with attributes, children, focus and removal. */
function fakeDocument() {
  const doc = { activeElement: null }
  doc.createElement = (tag) => ({
    tagName: tag.toUpperCase(), attrs: {}, children: [], parent: null, dataset: {}, style: {}, className: '', textContent: '', type: '',
    ownerDocument: doc,
    setAttribute(k, v) { this.attrs[k] = String(v) },
    getAttribute(k) { return this.attrs[k] ?? null },
    removeAttribute(k) { delete this.attrs[k] },
    appendChild(c) { c.parent = this; this.children.push(c); return c },
    remove() { if (this.parent) { this.parent.children = this.parent.children.filter((x) => x !== this); this.parent = null } },
    focus() { doc.activeElement = this },
    closest() { return null },
    querySelector() { return null },
    querySelectorAll() { return [] },
    cloneNode() {
      const c = doc.createElement(tag)
      Object.assign(c.attrs, this.attrs)
      Object.assign(c.dataset, this.dataset)
      c.className = this.className
      return c
    }
  })
  doc.body = doc.createElement('body')
  return doc
}
const key = (k) => {
  const e = { key: k, prevented: false, preventDefault() { e.prevented = true }, stopPropagation() {} }
  return e
}

const TOOLS = ['checkPhotos', 'requestPhotos', 'decideCase', 'completeScope']
const call = (time, tools, finishedSinceLastTurn = [], answer = '') => ({
  time, durationMs: 1000, model: 'test', turn: 1, answer, blocked: [], stillRunning: [], finishedSinceLastTurn,
  offered: TOOLS, tools: tools.map(([name, args = {}]) => ({ name, args })), tokens: 0, input: ''
})

/** S-2026-0042 after the customer sent the original photo, decided for settlement. */
function settled() {
  return {
    id: 'pi', start: '2026-11-24T09:00:00.000Z', end: '2026-11-24T09:02:12.000Z', state: 'COMPLETED',
    activities: [
      { activityId: 'checkPhotos', startTime: '2026-11-24T09:00:05.000Z', endTime: '2026-11-24T09:00:15.000Z' },
      { activityId: 'requestPhotos', startTime: '2026-11-24T09:00:20.000Z', endTime: '2026-11-24T09:00:55.000Z' },
      { activityId: 'addPhoto', startTime: '2026-11-24T09:00:55.000Z', endTime: '2026-11-24T09:00:55.000Z' },
      { activityId: 'checkPhotos', startTime: '2026-11-24T09:01:00.000Z', endTime: '2026-11-24T09:01:10.000Z' },
      { activityId: 'decideCase', startTime: '2026-11-24T09:01:20.000Z', endTime: '2026-11-24T09:02:00.000Z' }
    ],
    results: [
      { activityId: 'checkPhotos', values: { missingViews: 'Overview, License plate' } },
      { activityId: 'requestPhotos', endedAt: 'addPhoto', values: { receivedPhoto: 'photo2' } },
      { activityId: 'checkPhotos', values: { missingViews: '', licensePlate: 'MA-CS 2026E', forensicsFinding: '2 photo(s) checked. No anomalies (simulation).' } },
      { activityId: 'decideCase', values: { decision: 'settle', justification: 'Photos complete.' } }
    ],
    agentCalls: [
      call('2026-11-24T09:00:05.000Z', [['checkPhotos', { reason: 'First check (checkPhotos)' }]]),
      call('2026-11-24T09:00:20.000Z', [['requestPhotos', { customerMessage: 'Please send an overview photo.' }]], [{ activityId: 'checkPhotos', results: { missingViews: 'Overview' } }]),
      call('2026-11-24T09:01:00.000Z', [['checkPhotos', { reason: 'Photo sent in' }]], [{ activityId: 'requestPhotos', results: { receivedPhoto: 'photo2' } }]),
      call('2026-11-24T09:01:20.000Z', [['decideCase', { proposal: 'settle', recommendation: 'Settlement recommended.' }]]),
      call('2026-11-24T09:02:05.000Z', [['completeScope']]),
      call('2026-11-24T09:02:10.000Z', [], [], 'Released for settlement.')
    ],
    vars: {
      caseData: { policyHolder: 'Erika Musterfrau', contractLicensePlate: 'MA-CS 2026E' }, licensePlate: 'MA-CS 2026E', missingViews: '',
      forensicsFinding: '2 photo(s) checked. No anomalies (simulation).', decision: 'settle', justification: 'Photos complete.',
      customerLetter: 'Dear Erika Musterfrau, …', customerLetterByAi: true, agentOutput: 'Released for settlement.'
    },
    files: { photo1: { id: 'v1', filename: 's42-detail.jpg' }, photo2: { id: 'v2', filename: 'overview-from-customer.jpg' } },
    task: null, incident: null
  }
}

test('every text is there, none empty', () => {
  for (const [key, text] of Object.entries(allTexts)) assert.ok(String(text).trim(), key)
})

test('t fills placeholders', () => {
  assert.equal(t('plate_ok', { k: 'MA-CS 2026E' }), 'Plate MA-CS 2026E matches the policy')
  assert.equal(t('no_such_key'), 'no_such_key')
})

test('times: en-US dates, durations', () => {
  assert.equal(day('2026-11-17'), 'Nov 17, 2026')
  assert.equal(day('not a date'), 'not a date')
  assert.equal(dur(42000), '42 s')
  assert.equal(dur(185000), '3 min 05 s')
  assert.equal(between('2026-11-24T10:00:00Z', '2026-11-24T10:03:05Z'), '3 min 05 s')
})

test('plain: tool names out of model texts', () => {
  assert.equal(plain('First check (checkPhotos)'), 'First check')
  assert.equal(plain('I will use requestPhotos now'), 'I will use «Request photo» now')
})

test('the agent path: tools, the people between them, the file note, the letter', () => {
  const p = pathItems(settled())
  assert.deepEqual(p.items.map((i) => i.title), [
    'Check photos', 'Request photo', 'Customer sends a photo', 'Check photos', 'Hand over', 'Claims handler: Settle', 'Agent’s file note', 'Letter to the customer'
  ])
  assert.equal(p.items[0].text, 'First check')
  assert.equal(p.items[6].text, 'Released for settlement.')
  assert.ok(p.ai > 0 && p.people > 0)
})

test('the agent path: every tool a call chose, its answers while waiting, an answer before any tool', () => {
  const d = {
    id: 'pi', start: '2026-11-24T09:00:00.000Z', end: null, state: 'ACTIVE',
    activities: [
      { activityId: 'checkPhotos', startTime: '2026-11-24T09:00:05.000Z', endTime: '2026-11-24T09:00:15.000Z' },
      { activityId: 'requestPhotos', startTime: '2026-11-24T09:00:05.000Z', endTime: null }
    ],
    results: [{ activityId: 'checkPhotos', values: { missingViews: 'Overview' } }],
    agentCalls: [
      call('2026-11-24T09:00:02.000Z', [], [], 'Looking at the claim first.'),
      // one call, two tools at once
      call('2026-11-24T09:00:05.000Z', [['checkPhotos', { reason: 'See what is there' }], ['requestPhotos', { customerMessage: 'Please send an overview photo (photo2).' }]]),
      // the model only answers while the customer is asked
      call('2026-11-24T09:00:20.000Z', [], [], 'Waiting for the customer’s photo.'),
      call('2026-11-24T09:00:40.000Z', [], [], 'Still waiting; photo1 shows no plate.')
    ],
    vars: {}, files: { photo1: { id: 'v1', filename: 's42-detail.jpg' } },
    task: { id: 't', taskDefinitionKey: 'requestPhotos', created: '2026-11-24T09:00:05.000Z' }
  }
  const nowMs = Date.parse('2026-11-24T09:01:00.000Z')
  const p = pathItems(d, nowMs)
  assert.deepEqual(p.items.map((i) => i.title), ['Answer only', 'Check photos', 'Request photo', 'Waiting for a photo from the customer'])
  assert.equal(p.items[0].text, 'Looking at the claim first.')
  assert.equal(p.items[2].text, 'Please send an overview photo.')
  assert.deepEqual(p.items[2].waiting, ['Waiting for the customer’s photo.', 'Still waiting; detail photo shows no plate.'])
  // the open step names the other tool of its call and what the agent answered while it waited
  const el = { innerHTML: '', onclick: null, querySelectorAll: () => [] }
  drawPath(el, d, { node: 2, pinned: true, raw: false }, nowMs)
  assert.match(el.innerHTML, /Also chose<\/div><div><span class="k-tool">Check photos<\/span>/)
  assert.match(el.innerHTML, /Answered while waiting<\/div><div><div class="k-why">Waiting for the customer’s photo\.<\/div><div class="k-why">Still waiting/)
  // the button to the raw text says what it shows: the last message, not the whole request; it is a button, not a link
  assert.match(el.innerHTML, /<button type="button" class="k-link" data-raw aria-expanded="false">Last message to the model and its answer<\/button>/)
  // the choices name both tools of the call in its result, with what the first one found
  assert.match(choicesHtml(d, nowMs), /<td class="k-dp-what warn"><b>Check photos \+ Request photo<\/b><small>Missing: overview<\/small><\/td>/)
})

test('plain: photo variables in words after what the photo shows', () => {
  const d = { files: { photo1: { filename: 's42-detail.jpg' }, photo2: { filename: 'overview-from-customer.jpg' }, photo3: { filename: 'x.jpg' } } }
  assert.equal(plain('Note: photo2 shows traces of editing; photo1 is fine.', d), 'Note: overview photo shows traces of editing; detail photo is fine.')
  assert.equal(plain('The overview photo (photo2) is sharp, photo3 too.', d), 'The overview photo is sharp, photo 3 too.')
  assert.equal(plain('photo2 as it is'), 'photo2 as it is')
  // the findings show the forensics in these words
  const s = settled()
  s.vars.forensicsFinding = '2 photo(s) checked. Note: photo2 shows traces of subsequent editing (simulation).'
  assert.equal(findings(s).at(-1).detail, '2 photo(s) checked. Note: overview photo shows traces of subsequent editing (simulation).')
})

test('decision after the agent: only an explicit proposal is preset, else a neutral "No AI recommendation"', () => {
  const d = settled()
  d.end = null
  d.state = 'ACTIVE'
  d.task = { id: 't', taskDefinitionKey: 'decideCaseAfterAgent', created: '2026-11-24T09:02:00.000Z' }
  // the process model's note when the agent presented nothing: not "the agent's earlier recommendation"
  d.vars.proposal = ''
  d.vars.recommendation = 'The agent ended without presenting the case for a decision and made no proposal. Check the findings and decide.'
  let r = recommendationView(d)
  assert.equal(r.proposal, null)
  assert.match(r.html, /^<div class="k-reco none"><div class="k-lead">No AI recommendation<\/div><p>The agent ended without presenting/)
  assert.doesNotMatch(r.html, /earlier recommendation/)
  // a text that sounds like a direction is not read for one after the agent
  d.vars.recommendation = 'Settlement recommended: the photos are complete.'
  r = recommendationView(d)
  assert.equal(r.proposal, null)
  assert.doesNotMatch(r.html, /AI recommends/)
  // nothing at all: the screen's own sentence
  d.vars.recommendation = ''
  assert.match(recommendationView(d).html, /<p>The agent ended without presenting the claim for a decision/)
  // an explicit proposal is preset, as the agent's earlier recommendation
  d.vars.proposal = 'review'
  d.vars.recommendation = 'Review: the plate on photo2 differs.'
  r = recommendationView(d)
  assert.equal(r.proposal, 'review')
  assert.match(r.html, /The agent’s earlier recommendation<\/div><div class="k-lead">AI recommends: review further<\/div><p>The plate on overview photo differs\.<\/p>/)
  // in the agent's own "Decide claim" a missing proposal is still read from the text, cautiously
  d.task.taskDefinitionKey = 'decideCase'
  d.vars.proposal = ''
  d.vars.recommendation = 'Settlement recommended.'
  assert.equal(recommendationView(d).proposal, 'settle')
  assert.doesNotMatch(recommendationView(d).html, /earlier recommendation/)
})

test('the enlarged photo is a modal dialog: the focus goes in and stays, Esc, Enter or Space close it, the focus returns', () => {
  for (const k of ['Escape', 'Enter', ' ']) {
    const doc = fakeDocument()
    const frame = doc.createElement('div')
    Object.assign(frame.dataset, { photo: 'photo1', alt: 'Overview' })
    frame.setAttribute('role', 'button')
    frame.setAttribute('tabindex', '0')
    frame.setAttribute('aria-label', 'Enlarge: Overview')
    const zoom = openZoom(frame)
    assert.deepEqual([zoom.getAttribute('role'), zoom.getAttribute('aria-modal'), zoom.getAttribute('aria-label')], ['dialog', 'true', 'Overview'])
    assert.equal(zoom.parent, doc.body)
    const [big, close] = zoom.children
    // the copy is a picture, not a second button
    assert.deepEqual([big.getAttribute('role'), big.getAttribute('tabindex'), big.getAttribute('aria-label')], [null, null, null])
    assert.equal(doc.activeElement, close)
    assert.deepEqual([close.tagName, close.type, close.getAttribute('aria-label')], ['BUTTON', 'button', 'Close'])
    const tab = key('Tab')
    zoom.onkeydown(tab)
    assert.ok(tab.prevented)
    assert.equal(zoom.parent, doc.body)
    zoom.onkeydown(key(k))
    assert.equal(zoom.parent, null, k)
    assert.equal(doc.activeElement, frame, k)
  }
})

test('photos: every frame is a button for the keyboard; Enter and Space enlarge it, other keys do not', () => {
  const html = photosHtml({ files: { photo1: { id: 'a', filename: 'x-overview.jpg' } }, results: [], vars: {} })
  assert.match(html, /<div class="k-photo" data-photo="photo1" data-file="a" data-alt="Overview" role="button" tabindex="0" aria-label="Enlarge: Overview">/)
  const doc = fakeDocument()
  const frame = doc.createElement('div')
  Object.assign(frame.dataset, { photo: 'photo1', file: 'a', alt: 'Overview' })
  loadPhotos({ querySelectorAll: () => [frame] }, { file: () => new Promise(() => {}) })
  const other = key('a')
  frame.onkeydown(other)
  assert.equal(doc.body.children.length, 0)
  for (const k of ['Enter', ' ']) {
    const e = key(k)
    frame.onkeydown(e)
    assert.ok(e.prevented)
    assert.equal(doc.body.children.length, 1)
    doc.body.children[0].onkeydown(key('Escape'))
    assert.equal(doc.body.children.length, 0)
  }
  frame.onclick()
  assert.equal(doc.body.children[0].getAttribute('role'), 'dialog')
})

test('questions on the page and list errors, instead of confirm() and an empty list', () => {
  const html = askHtml('Delete the claim and its history?')
  assert.match(html, /^<div class="k-ask" role="alertdialog" aria-label="Delete the claim and its history\?"><p>Delete the claim and its history\?<\/p>/)
  // the safe choice first; the buttons say what they do
  assert.ok(html.indexOf('data-ask="no">Keep<') > 0 && html.indexOf('data-ask="no">Keep<') < html.indexOf('data-ask="yes">Delete<'))
  const cancel = askHtml(t('cancel_q'), { no: t('ask_keep_running'), yes: t('ask_cancel_delete') })
  assert.match(cancel, /<p>Cancel this running claim and delete it with its history\? Nothing changes in the claims system; the claim can then be taken over again\.<\/p>/)
  assert.match(cancel, /data-ask="no">Keep running<\/button><button type="button" class="k-btn" data-ask="yes">Cancel and delete<\/button>/)
  assert.equal(loadErrorHtml(''), '')
  assert.equal(loadErrorHtml('You are not authorized to do this.'), '<p class="k-err" role="alert">The list could not be loaded: You are not authorized to do this.</p>')
})

test('sample photos of the report go out under a customer’s name, not the fixture’s', () => {
  const taken = new Set()
  assert.deepEqual(['s43-photo1-overview.jpg', 's43-photo2-detail.jpg', 's43-photo3-rear-plate.jpg', 's42-detail.jpg'].map((f) => uploadName(f, taken)),
    ['overview-from-customer.jpg', 'detail-from-customer.jpg', 'rear-from-customer.jpg', 'detail-from-customer-2.jpg'])
  assert.equal(uploadName('s42-detail.jpg'), 'detail-from-customer.jpg')
})

test('the agent’s choices: the intro, the legend, a column per tool with what it does and who it waits for', () => {
  const html = choicesHtml(settled())
  const count = (re) => (html.match(re) || []).length
  assert.match(html, /^<p class="k-dp-intro">Per model call: what was available and what the agent chose\. The tools are the activities in the process model; CIB seven passes them to the language model\.<\/p>/)
  // the legend above the table: the marks, the customer and the claims handler, the line
  const legend = html.match(/<ul class="k-dp-legend" aria-label="Legend">(.*?)<\/ul>/)[1]
  assert.deepEqual([...legend.matchAll(/<\/span>([^<]+)<\/li>/g)].map((m) => m[1]),
    ['chosen', 'available', 'locked while another step runs', 'Customer', 'Claims handler', 'The agent’s path'])
  assert.ok(html.indexOf('k-dp-legend') < html.indexOf('<table'))
  // the head: the model call, a column per tool offered and one for an answer only, the result
  assert.match(html, /<thead><tr><th scope="col" class="k-dp-nr">Model call<\/th>/)
  assert.equal(count(/<th scope="col"/g), 7)
  const heads = [...html.matchAll(/<th scope="col" class="k-dp-col">(.*?)<\/th>/g)].map((m) => m[1])
  assert.deepEqual(heads.map((h) => h.match(/<b>([^<]+)<\/b>/)[1]), ['Check photos', 'Request photo', 'Hand over', 'Finish', 'Answer only'])
  assert.match(heads[0], /<small>Language model and image forensics check all photos<\/small>$/)
  assert.match(heads[4], /<small>No tool: a status update while it waits, or the file note at the end<\/small>$/)
  // the tools that wait for a person carry a role tag, the others none
  assert.deepEqual(heads.map((h) => h.match(/<span class="k-dp-role (\w+)"><svg[^]*?<\/svg>([^<]+)<\/span>/)?.slice(1, 3) || null),
    [null, ['customer', 'Customer'], ['handler', 'Claims handler'], null, null])
  assert.match(html, /<th scope="col" class="k-dp-what">Result<\/th>/)
})

test('the agent’s choices: calls with time and answer time, rounds as bands, a result per row, the people tinted', () => {
  const d = settled()
  d.agentCalls.forEach((c, i) => { c.turn = [1, 2, 3, 4, 5, 5][i] })
  d.agentCalls[1].blocked = ['decideCase']
  d.agentCalls[1].stillRunning = ['checkPhotos']
  d.agentCalls[4].finishedSinceLastTurn = [{ activityId: 'decideCase', results: {} }]
  const html = choicesHtml(d)
  const count = (re) => (html.match(re) || []).length
  assert.equal(count(/<th scope="rowgroup"/g), 5)
  assert.equal(count(/<th scope="row"/g), 8)                        // six model calls, the customer, the claims handler
  // the round's name in the call column, what started it and the time waited in the result column: the line crosses the band
  assert.match(html, /Round 1<\/b><\/th>(<td><\/td>){5}<td class="k-dp-what">triggered by: claim taken over<\/td>/)
  assert.match(html, /Round 3<\/b><\/th>(<td><\/td>){5}<td class="k-dp-what">triggered by: Customer sends a photo<\/td>/)
  assert.match(html, /Round 5<\/b><\/th>(<td><\/td>){5}<td class="k-dp-what">triggered by: Claims handler: Settle<\/td>/)
  // a row per model call: "Call N · time · duration"
  assert.match(html, /<tr class="k-dp-c"><th scope="row" class="k-dp-nr"><b>Call 1<\/b><small><time datetime="2026-11-24T09:00:05\.000Z">[^<]+<\/time> · 1\.0 s<\/small><\/th>/)
  // the result column: a bold title and a detail line, the border in the tone of what came of it
  const results = [...html.matchAll(/<tr class="k-dp-c[^"]*">.*?<td class="k-dp-what([^"]*)"><b>([^<]+)<\/b>(?:<small>([^<]*)<\/small>)?<\/td><\/tr>/g)]
    .map((m) => [m[2], m[3] || '', m[1].trim()])
  assert.deepEqual(results, [
    ['Check photos', 'Missing: overview, license plate', 'warn'],
    ['Request photo', 'Customer sends a photo', 'ok'],
    ['Check photos · check 2', 'All views present', 'ok'],
    ['Hand over', 'Claims handler: Settle', 'ok'],
    ['Finish', 'Work finished, then the file note', ''],
    ['Agent’s file note', 'Released for settlement.', '']
  ])
  // the customer and the claims handler: their own rows, tinted, with their time span, the person in the tool's column
  assert.match(html, /<tr class="k-dp-p customer"><th scope="row" class="k-dp-nr"><b><svg[^]*?<\/svg>Customer<\/b><small>[^<]+ to [^<]+<\/small><\/th><td><\/td><td><span class="k-dp-m person customer" title="Customer">/)
  assert.match(html, /<td class="k-dp-what"><b>Photo sent<\/b><small>Overview photo<\/small><small>Duration 35 s<\/small><\/td>/)
  assert.match(html, /<tr class="k-dp-p handler"><th scope="row" class="k-dp-nr"><b><svg[^]*?<\/svg>Claims handler<\/b><small>[^<]+ to [^<]+<\/small><\/th><td><\/td><td><\/td><td><span class="k-dp-m person handler"/)
  assert.match(html, /<b>Settle<\/b><small>“Photos complete\.”<\/small><small>Duration 40 s<\/small>/)
  // chosen, locked, the path line
  assert.equal(count(/class="k-dp-m on"/g), 6 + 1)                 // one per call, one in the legend
  assert.match(html, /locked while Check photos runs/)
  assert.match(html, /<svg class="k-dp-line" aria-hidden="true" focusable="false"><path d=""\/><\/svg>/)
  // the steps view stays the default; the choices view draws into the same element
  const el = { innerHTML: '', onclick: null, querySelectorAll: () => [] }
  drawPath(el, d, { view: 'choices' })
  assert.match(el.innerHTML, /role="region" tabindex="0"/)
  assert.equal(choicesHtml({ ...d, agentCalls: [], activities: [] }), `<div class="k-hint">${t('no_decision_yet')}</div>`)
})

test('the agent’s choices while people are waited for, and after the agent: the claims handler decides', () => {
  const d = settled()
  d.end = null
  d.state = 'ACTIVE'
  d.activities[4].endTime = null
  d.results = d.results.slice(0, 3)
  d.agentCalls = d.agentCalls.slice(0, 4)
  d.task = { id: 't', taskDefinitionKey: 'decideCase', created: '2026-11-24T09:01:20.000Z' }
  let html = choicesHtml(d, Date.parse('2026-11-24T09:01:50.000Z'))
  assert.match(html, /<td class="k-dp-what warn"><b>Hand over<\/b><small>Waiting for the claims handler<\/small><\/td>/)
  assert.match(html, /<tr class="k-dp-p handler wait"><th scope="row" class="k-dp-nr"><b><svg[^]*?<\/svg>Claims handler<\/b><small>since [^<]+<\/small>/)
  assert.match(html, /<span class="k-dp-m person handler wait"/)
  assert.match(html, /<b>Waiting for the decision<\/b><\/td>/)
  // the agent ended without a decision: the process model's step, in the claims handler's color, without a mark
  const after = {
    id: 'pi', start: '2026-11-24T09:00:00.000Z', end: null, state: 'ACTIVE', files: {}, results: [], vars: { decision: 'review', justification: 'Plate differs.' },
    activities: [{ activityId: 'decideCaseAfterAgent', startTime: '2026-11-24T09:00:05.000Z', endTime: '2026-11-24T09:00:45.000Z' }],
    agentCalls: [], task: null
  }
  html = choicesHtml(after)
  assert.match(html, /<tbody><tr class="k-dp-p handler"><th scope="row" class="k-dp-nr"><b><svg[^]*?<\/svg>Claims handler<\/b><small>[^<]+ to [^<]+<\/small><\/th>(<td><\/td>){5}<td class="k-dp-what"><b>Review further<\/b><small>Process model: the claims handler decides<\/small><small>“Plate differs\.”<\/small><small>Duration 40 s<\/small><\/td><\/tr><\/tbody>/)
  // the line: soft curves from point to point
  assert.equal(curve([[10, 10], [50, 30], [20, 70]]), 'M10.0 10.0 C10.0 20.0 50.0 20.0 50.0 30.0 C50.0 50.0 20.0 50.0 20.0 70.0')
  assert.equal(curve([]), '')
})

test('findings and the suggested reason for settlement', () => {
  const d = settled()
  assert.deepEqual(findings(d).map((c) => c.cls), ['ok', 'ok', 'ok'])
  assert.equal(suggestion('settle', d), 'Photos complete, plate as on the policy, photo forensics found nothing.')
  assert.equal(suggestion('review', d), '')
  d.vars.licensePlate = 'KL 4711'
  d.results[2].values.licensePlate = 'KL 4711'
  assert.equal(findings(d)[1].cls, 'bad')
  assert.equal(suggestion('review', d), 'The license plate on the photo (KL 4711) differs from the policy (MA-CS 2026E). Clarify before settling.')
})

test('now: a finished claim, and a decision that waits', () => {
  assert.equal(now(settled()).text, 'Released for settlement')
  const d = settled()
  d.end = null
  d.state = 'ACTIVE'
  d.task = { id: 't', taskDefinitionKey: 'decideCase', created: new Date().toISOString() }
  assert.equal(now(d).kind, 'warn')
})

test('the agent path when the agent chose nothing: the hand-over by the process model is the open step', () => {
  const el = { innerHTML: '', onclick: null, querySelectorAll: () => [] }
  const d = {
    id: 'pi', start: '2026-11-24T09:00:00.000Z', end: null, activities: [{ activityId: 'decideCaseAfterAgent', startTime: '2026-11-24T09:00:05.000Z' }],
    results: [], agentCalls: [], vars: {}, files: {}, task: { taskDefinitionKey: 'decideCaseAfterAgent', created: '2026-11-24T09:00:05.000Z' }
  }
  const state = { node: null, raw: false }
  drawPath(el, d, state, Date.parse('2026-11-24T09:01:00.000Z'))
  assert.equal(state.node, 0)
  assert.match(el.innerHTML, /k-pane/)
})

test('now: after the decision the file note, after the agent the letter', () => {
  const d = settled()
  d.end = null
  d.state = 'ACTIVE'
  assert.equal(now(d).text, 'AI agent is writing the file note')
  d.activities.push({ activityId: 'claimAgent', startTime: '2026-11-24T09:00:01.000Z', endTime: '2026-11-24T09:02:11.000Z' })
  d.activities.push({ activityId: 'writeCustomerLetter', startTime: '2026-11-24T09:02:11.000Z', endTime: null })
  const n = now(d, Date.parse('2026-11-24T09:02:20.000Z'))
  assert.deepEqual([n.text, n.sub], ['AI is writing the letter to the customer', 'Language model, then a fixed check rule · 9 s'])
})

test('incidents as plain sentences', () => {
  assert.equal(incidentText({ activityId: 'readClaim', incidentMessage: 'Claims system answered with HTTP 404: …' }), 'The claims system does not know this claim.')
  assert.equal(incidentText({ activityId: 'imageForensics', incidentMessage: 'HTCL-02007 Unable to execute HTTP request' }), 'The photo forensics service cannot be reached.')
  assert.equal(incidentText({ activityId: 'storeBoxes', incidentMessage: 'Connection refused' }), 'An external system cannot be reached (storeBoxes).')
  assert.equal(incidentText({ activityId: 'writeCustomerLetter', incidentMessage: 'timeout' }), 'The language model did not answer or rejected the request.')
  assert.equal(incidentText({ activityId: 'somewhere', incidentMessage: 'x' }), 'Incident at “somewhere”.')
})

test('taskReady: only after the agent finished its turn, or after 20 s', () => {
  const d = settled()
  d.task = { id: 't', created: new Date().toISOString() }
  assert.equal(taskReady(d), true)                     // the newest call is a plain answer
  d.agentCalls.push(call('2026-11-24T09:02:11.000Z', [['decideCase', {}]]))
  assert.equal(taskReady(d), false)                    // the agent still writes to the same execution
  d.task.created = new Date(Date.now() - 30000).toISOString()
  assert.equal(taskReady(d), true)
})

test('pictures that are not real photos: a red chip first, and the review names it', () => {
  const d = settled()
  d.vars.photosReal = false
  const chips = findings(d)
  assert.deepEqual({ cls: chips[0].cls, text: chips[0].text }, { cls: 'bad', text: 'Not a real photo' })
  // the label's detail is the language model's own words on the photos
  assert.equal(chips[0].detail, d.vars.photoFinding || '')
  assert.equal(suggestion('review', d), 'The AI sees no real photo: a drawing, rendering or generated image. Clarify before settling.')
})

test('photos: the AI\'s "not a real photo" marks every photo of the claim, beside the forensics mark', () => {
  const d = {
    files: { photo1: { id: 'a', filename: 'overview.jpg' }, photo2: { id: 'b', filename: 'detail.jpg' } },
    results: [],
    vars: { photosReal: false, forensicsFinding: '2 photo(s) checked (10 KB). Note: photo2 shows traces of subsequent editing (simulation).' }
  }
  const count = (html, re) => (html.match(re) || []).length
  let html = photosHtml(d)
  assert.equal(count(html, /class="k-photo flag"/g), 2)
  assert.equal(count(html, />not a real photo</g), 2)
  assert.equal(count(html, />signs of editing</g), 1)
  d.vars.photosReal = 'true'
  html = photosHtml(d)
  assert.equal(count(html, /class="k-photo flag"/g), 1)
  assert.equal(count(html, />not a real photo</g), 0)
})

test('the name of the app in the header', () => {
  assert.equal(t('app_title'), 'AI Claims Desk')
  assert.equal(t('app_sub'), 'Car claims with an AI agent · process in CIB seven')
  // the error of the sign-in names the lockout after failed attempts
  assert.match(t('si_bad'), /after 10 failed attempts in a row it locks the user until an administrator unlocks it/)
})

test('stages: a check mark or the number, a caption under each', () => {
  const d = settled()
  const captions = (x) => [...stepsHtml(x).matchAll(/<small>([^<]*)<\/small>/g)].map((m) => m[1])
  assert.deepEqual(captions(d), ['claim and photos', '2 checks', 'photo sent', 'claims handler', 'for settlement'])
  assert.equal((stepsHtml(d).match(/<li class="done">/g) || []).length, 5)
  d.files.claimReport = { id: 'r' }
  assert.equal(captions(d)[0], 'from the claims system')
  // handed over, the claims handler decides: the decision is the current stage, then "note and letter"
  d.end = null
  d.state = 'ACTIVE'
  d.activities[4].endTime = null
  d.results = d.results.slice(0, 3)
  d.task = { id: 't', taskDefinitionKey: 'decideCase', created: '2026-11-24T09:01:20.000Z' }
  const html = stepsHtml(d)
  assert.match(html, /<li class="now" aria-current="step"><span class="k-step-dot" aria-hidden="true">4<\/span><span class="k-step-t"><b>Decision<\/b><small>claims handler<\/small><span class="k-sr"> \(in progress\)<\/span>/)
  assert.match(html, /<li><span class="k-step-dot" aria-hidden="true">5<\/span><span class="k-step-t"><b>Handed over<\/b><small>note and letter<\/small><\/span><\/li>/)
  // the captions one by one
  assert.equal(stepCaption({ key: 'customer', state: 'active', asked: true, result: null }), 'photo requested')
  assert.equal(stepCaption({ key: 'customer', state: 'done', asked: true, result: 'deadline' }), 'no reply')
  assert.equal(stepCaption({ key: 'customer', state: 'skipped', asked: false, handedOver: true }), 'not needed')
  assert.equal(stepCaption({ key: 'customer', state: 'skipped', asked: false, handedOver: false }), 'not asked')
  assert.equal(stepCaption({ key: 'customer', state: 'todo', asked: false }), 'if needed')
  assert.equal(stepCaption({ key: 'ai', state: 'active', checks: 0, agentEnded: false }), 'photos and report')
  assert.equal(stepCaption({ key: 'ai', state: 'done', checks: 1 }), '1 check')
  assert.equal(stepCaption({ key: 'end', state: 'done', outcome: 'review' }), 'for review')
})

test('now: who works and for how long; the seconds hidden from screen readers, the dots only for the eye', () => {
  const d = settled()
  d.end = null
  d.state = 'ACTIVE'
  d.results = d.results.slice(0, 2)
  d.activities = [...d.activities.slice(0, 3), { activityId: 'checkPhotos', startTime: '2026-11-24T09:01:00.000Z', endTime: null }]
  d.agentCalls = d.agentCalls.slice(0, 3)
  const at = Date.parse('2026-11-24T09:01:12.000Z')
  const n = now(d, at)
  assert.deepEqual([n.kind, n.text, n.who, n.sub], ['run', 'AI is checking the photo sent in', 'Language model and image forensics', 'Language model and image forensics · 12 s'])
  assert.equal(nowSub({ who: 'Language model', since: '2026-11-24T09:01:00.000Z' }, at), 'Language model · 12 s')
  const html = nowHtml(n, at)
  assert.match(html, /<span class="k-now-t">AI is checking the photo sent in<span class="k-dots" aria-hidden="true">/)
  assert.match(html, /<small>Language model and image forensics<span class="k-now-since" aria-hidden="true"> · 12 s<\/span><\/small>/)
  // waiting for a person: "Now", the sentence and what is to do
  d.task = { id: 't', taskDefinitionKey: 'decideCase', created: '2026-11-24T09:01:20.000Z' }
  assert.match(nowHtml(now(d)), /^<div class="k-now warn"><span class="k-dot warn"><\/span><div><span class="k-now-l">Now<\/span><span class="k-now-t">Awaiting your decision<\/span><small>Your decision is below<\/small>/)
})

test('findings of the decision as three blocks: views with "sent in", the plate as a plate against the policy, the forensics', () => {
  const d = settled()
  let e = evidence(d)
  assert.deepEqual([e.checked, e.present, e.views.filter((v) => v.sentIn).map((v) => v.name), e.plate, e.forensics.tone, e.simulated],
    [true, 3, ['Overview', 'License plate'], { read: 'MA-CS 2026E', policy: 'MA-CS 2026E', match: true }, 'success', true])
  let html = blocksHtml(d)
  assert.match(html, /<div class="k-fb-l">Views <b>3\/3<\/b><\/div>/)
  assert.equal((html.match(/<em>sent in<\/em>/g) || []).length, 2)
  assert.match(html, /<span class="k-plate">MA-CS 2026E<\/span><span class="k-chip ok"><svg[^]*?<\/svg>as on the policy<\/span>/)
  assert.match(html, /Image forensics <span class="k-tag sim">Simulation<\/span><\/div><span class="k-chip ok"><svg[^]*?<\/svg>Nothing found</)
  // another plate on the photo, and the forensics see editing on the photo sent in
  d.vars.licensePlate = 'KL 4711'
  d.vars.forensicsFinding = '2 photo(s) checked. Note: photo2 shows traces of subsequent editing (simulation).'
  html = blocksHtml(d)
  assert.match(html, /<span class="k-plate">KL 4711<\/span><span class="k-chip bad"><svg[^]*?<\/svg>Policy: MA-CS 2026E<\/span>/)
  assert.match(html, /<span class="k-chip bad"><svg[^]*?<\/svg>Signs of editing on the overview photo<\/span>/)
  // the forensics service out: no finding; a real service: no simulation tag
  d.vars.forensicsFinding = 'Forensics unreachable: no finding.'
  assert.match(blocksHtml(d), /Image forensics<\/div><span class="k-chip warn"><svg[^]*?<\/svg>Service unreachable, no finding/)
  // before the first photo check
  e = evidence({ results: [], vars: {}, files: {} })
  assert.equal(e.checked, false)
  html = blocksHtml({ results: [], vars: {}, files: {} })
  assert.doesNotMatch(html, /<b>0\/3<\/b>/)
  assert.equal((html.match(/not checked yet/g) || []).length, 2)
})

test('the photos small beside the findings: buttons for the photo dialog, the marks in their name and as a badge', () => {
  const d = settled()
  d.vars.forensicsFinding = '2 photo(s) checked. Note: photo2 shows traces of subsequent editing (simulation).'
  const html = thumbsHtml(d)
  assert.match(html, /^<div class="k-thumbs" role="group" aria-label="Photos">/)
  assert.match(html, /<div class="k-photo k-thumb" data-photo="photo1" data-file="v1" data-alt="Damage close-up" role="button" tabindex="0" aria-label="Enlarge: Damage close-up"/)
  assert.match(html, /<div class="k-photo k-thumb flag" data-photo="photo2" data-file="v2" data-alt="Overview" role="button" tabindex="0" aria-label="Enlarge: Overview · signs of editing"/)
  assert.equal((html.match(/class="k-thumb-m" aria-hidden="true"/g) || []).length, 1)
  d.vars.photosReal = false
  assert.match(thumbsHtml(d), /aria-label="Enlarge: Damage close-up · not a real photo"/)
  assert.equal(thumbsHtml({ ...d, files: {} }), '')
})

test('the suggested reason for review: the plate first, then forensics, missing views only without them', () => {
  const d = settled()
  d.vars.licensePlate = 'KL 4711'
  d.vars.forensicsFinding = '2 photo(s) checked. Note: photo2 shows traces of subsequent editing (simulation).'
  assert.equal(suggestion('review', d), 'The license plate on the photo (KL 4711) differs from the policy (MA-CS 2026E). ' +
    'Image forensics: signs of editing on the overview photo. Clarify before settling, request the original photo.')
  d.vars.licensePlate = 'MA-CS 2026E'
  d.vars.forensicsFinding = 'Forensics unreachable: no finding.'
  assert.equal(suggestion('review', d), 'Image forensics gave no result, the service was unreachable. Run the check before settling.')
  // only a view still missing after the request (deadline expired)
  d.vars.forensicsFinding = '1 photo(s) checked. No anomalies (simulation).'
  d.results[2].values.missingViews = 'Overview'
  assert.equal(suggestion('review', d), 'Photos incomplete, missing: overview. Request them before settling or inspect on site.')
})

test('radio groups: the arrow keys move round the end, other keys do nothing; one radio in the tab order', () => {
  assert.deepEqual([radioStep(0, 'ArrowRight', 2), radioStep(1, 'ArrowDown', 2), radioStep(0, 'ArrowLeft', 2), radioStep(0, 'ArrowUp', 3)], [1, 0, 1, 2])
  assert.deepEqual([radioStep(0, 'Enter', 2), radioStep(0, ' ', 2), radioStep(0, 'ArrowRight', 0)], [-1, -1, -1])
  // a small fake of two radios in a group
  const radio = (choice) => {
    const r = { dataset: { choice }, attrs: {}, classes: new Set(), tabIndex: 0, focused: false }
    r.setAttribute = (k, v) => { r.attrs[k] = v }
    r.classList = { toggle: (c, on) => (on ? r.classes.add(c) : r.classes.delete(c)) }
    r.focus = () => { r.focused = true }
    return r
  }
  const radios = [radio('settle'), radio('review')]
  const group = { querySelectorAll: () => radios }
  radios.forEach((r) => { r.closest = (s) => (s === '[role="radiogroup"]' ? group : r) })
  const root = { querySelectorAll: () => [group] }
  markRadios(root, () => false)
  assert.deepEqual(radios.map((r) => [r.attrs['aria-checked'], r.tabIndex]), [['false', 0], ['false', -1]])
  let picked = null
  const onKey = radioKeys((r) => { picked = r.dataset.choice; markRadios(root, (x) => x === r) })
  const e = key('ArrowRight')
  e.target = radios[0]
  onKey(e)
  assert.ok(e.prevented)
  assert.equal(picked, 'review')
  assert.ok(radios[1].focused)
  assert.deepEqual(radios.map((r) => [r.attrs['aria-checked'], r.tabIndex, r.classes.has('on')]), [['false', -1, false], ['true', 0, true]])
  const other = key('Tab')
  other.target = radios[1]
  onKey(other)
  assert.equal(other.prevented, false)
})

test('the agent’s panel in short: tools with counts, calls and answer time, one row per step, nothing of the details', () => {
  const d = settled()
  d.agentCalls[3].tools[0].args = { proposal: 'settle', recommendation: 'Settlement recommended.' }
  d.results[2].values.photosReal = false
  const html = agentHtml(d)
  const tools = [...html.matchAll(/<li(?: class="none")? title="[^"]*"><svg[^]*?<\/svg>([^<]*) <b>(\d+)×<\/b><\/li>/g)].map((m) => `${m[1]} ${m[2]}×`)
  assert.deepEqual(tools, ['Check photos 2×', 'Request photo 1×', 'Hand over 1×', 'Finish 1×'])
  assert.match(html, /<p class="ag-meta" title="[^"]+">6 model calls · total AI answer time 6 s<\/p>/)
  assert.match(html, /<button type="button" class="k-btn ghost k-sm" data-goto-path>Steps and choices<\/button>/)
  // a row: a button with the icon of the Steps view, the title, the time and at most one result line in its tone
  const rows = [...html.matchAll(/<li class="ag-r ([^"]+)"><button type="button" class="ag-row" data-row(?: data-node="(\d+)")? aria-label="([^"]+)"[^>]*>(.*?)<\/button><\/li>/g)]
  assert.deepEqual(rows.map((m) => [m[1], m[2] ?? null, m[3].replace(/, [^,]+$/, '')]), [
    ['start', null, 'Claim taken over'], ['a', '0', 'Check photos'], ['a', '1', 'Request photo'], ['h', '2', 'Customer sends a photo'],
    ['a', '3', 'Check photos'], ['a', '4', 'Hand over'], ['h', '5', 'Claims handler: Settle'], ['a', '6', 'Agent’s file note'],
    ['h done', '7', 'Letter to the customer']
  ])
  // the accessible name: the title and the time
  assert.match(rows[1][3], /^Check photos, \d{1,2}:\d{2}:\d{2} [AP]M$/)
  const lines = rows.map((m) => m[4].match(/<span class="ag-rr([^"]*)" id="agr-\d+">([^<]+)<\/span>/)?.slice(1, 3).map((s) => s.trim()) || null)
  assert.deepEqual(lines, [null, ['warn', 'Missing: overview, license plate'], null, null, ['bad', 'Not a real photo'], ['', 'Proposes: Settle'], null, null, ['', 'Written with AI']])
  assert.match(rows[1][0], /aria-describedby="agr-1"/)
  // no reasons, quotes, answers while waiting or the file note's text in the panel
  for (const text of ['First check', 'Please send an overview photo', 'Settlement recommended', 'Released for settlement.', 'Reason']) assert.doesNotMatch(html, new RegExp(text))
})

test('the agent’s panel: the live state as the last row, working now or waiting for a person', () => {
  const d = settled()
  const r = { ...d, end: null, state: 'ACTIVE', results: d.results.slice(0, 3), agentCalls: d.agentCalls.slice(0, 3), vars: { ...d.vars, customerLetter: '' } }
  r.activities = d.activities.slice(0, 4)
  let html = agentHtml(r, now(r))
  assert.match(html, /<li class="ag-r think live"><button type="button" class="ag-row" data-row aria-label="Working now" aria-describedby="agr-5"[^>]*><span class="k-ic run"><span class="k-ring"><\/span><\/span><span class="ag-rb"><span class="ag-rh"><b>Working now<span class="k-dots" aria-hidden="true">/)
  assert.match(html, /<span class="ag-rr" id="agr-5">AI agent is choosing the next step<\/span><\/span><\/button><\/li><\/ol>$/)
  // waiting for the customer: her step is the live row, nobody works
  const w = { ...r, results: d.results.slice(0, 1), agentCalls: d.agentCalls.slice(0, 2), task: { id: 't', taskDefinitionKey: 'requestPhotos', created: '2026-11-24T09:00:20.000Z' } }
  w.activities = [d.activities[0], { activityId: 'requestPhotos', startTime: '2026-11-24T09:00:20.000Z', endTime: null }]
  html = agentHtml(w, null)
  assert.match(html, /<li class="ag-r h wait live"><button type="button" class="ag-row" data-row data-node="2" aria-label="Waiting for a photo from the customer, [^"]+"[^>]*>[^]*<\/li><\/ol>$/)
  assert.doesNotMatch(html, /Working now/)
})

test('a row of the panel opens the same step of the agent’s path: same number, same title, same order', () => {
  const d = settled()
  const items = pathItems(d).items
  const rows = panelRows(d)
  // every step of the path has its row, in order; only the takeover has none
  assert.deepEqual(rows.filter((r) => r.node != null).map((r) => r.node), items.map((_, i) => i))
  rows.filter((r) => r.node != null).forEach((r) => assert.equal(r.title, items[r.node].title))
  assert.deepEqual(rows.filter((r) => r.node == null).map((r) => r.title), ['Claim taken over'])
  // the person rows carry the time of their step; the agent's rows the time of their model call
  assert.deepEqual(rows.map((r) => r.time), [d.start, d.agentCalls[0].time, d.agentCalls[1].time, '2026-11-24T09:00:55.000Z',
    d.agentCalls[2].time, d.agentCalls[3].time, '2026-11-24T09:02:00.000Z', d.agentCalls[5].time, d.end])
  // "working now" has no step: it only brings the path
  const working = { kind: 'run', text: 'AI agent is choosing the next step' }
  assert.deepEqual(panelRows(d, { working }).at(-1), { kind: 'think', icon: null, title: 'Working now', time: null, result: { text: working.text, tone: '' }, node: null, live: true })
  // the Steps view opens the step a row names, as a click on it would
  const el = { innerHTML: '', onclick: null, querySelectorAll: () => [] }
  drawPath(el, d, { view: 'steps', node: 5, pinned: true, raw: false })
  assert.match(el.innerHTML, /<button type="button" class="k-node h sel" data-node="5">[^]*?<b>Claims handler: Settle<\/b>/)
  assert.match(el.innerHTML, /<div class="k-pane"><div class="k-pane-h"><b>Claims handler: Settle<\/b>/)
})

test('the head of a claim as labeled facts, with the business key', () => {
  const d = settled()
  Object.assign(d.vars, { claimNumber: 'S-2026-0042' })
  Object.assign(d.vars.caseData, { vehicle: 'VW ID.4, white', damageDate: '2026-11-17', damageLocation: 'Stuttgart, driveway' })
  d.businessKey = 'CLAIM-20261124100000000'
  const html = factsHtml(d)
  assert.match(html, /^<div class="cv-eyebrow">Claim S-2026-0042<\/div><h2 class="cv-title">Erika Musterfrau<span class="cv-car"> · VW ID\.4, white<\/span><\/h2>/)
  const facts = [...html.matchAll(/<div(?: title="[^"]*")?><dt>([^<]+)<\/dt><dd[^>]*>(.*?)<\/dd><\/div>/g)].map((m) => [m[1], m[2].replace(/<span class="k-sr">.*?<\/span>/, '').replace(/<[^>]+>/g, '')])
  assert.deepEqual(facts, [['Date of damage', 'Nov 17, 2026'], ['Place', 'Stuttgart, driveway'], ['Plate on the policy', 'MA-CS 2026E'], ['Handling time', '2 min 12 s']])
  // the handling time says that it includes the waiting for the customer and the claims handler
  assert.match(html, /<div title="From the takeover from the claims system until the hand-over, including the waiting for the customer and the claims handler"><dt>Handling time<\/dt><dd class="cv-num"><span id="cvTime">2 min 12 s<\/span><span class="k-sr"> \(From the takeover/)
  assert.equal(refHtml(d), '<span class="cv-ref" title="Process instance pi">Business key CLAIM-20261124100000000</span>')
  // unknown facts are a dash, not an empty line
  d.vars.caseData = {}
  assert.equal((factsHtml(d).match(/<dd[^>]*>–<\/dd>/g) || []).length, 3)
})

test('a finished claim: one result card with the decision, the reason, the file note and the letter', () => {
  const d = settled()
  let html = resultHtml(d)
  assert.match(html, /^<section class="k-card cv-result ok" aria-label="Result"><div class="cv-result-h"><h3 class="cv-result-t"><svg[^]*?<\/svg>Released for settlement<\/h3>/)
  assert.match(html, new RegExp(`<span class="k-hint">${dateTime(d.end)}</span>`))
  assert.match(html, /<blockquote class="cv-reason"><span>Claims handler’s reason<\/span>“Photos complete\.”<\/blockquote>/)
  assert.match(html, /<div class="cv-doc-h"><svg[^]*?<\/svg>The AI agent’s file note<\/div><p>Released for settlement\.<\/p>/)
  assert.match(html, /<span>Letter to Erika Musterfrau<\/span><span class="k-tag ai" title="written with AI, checked by a fixed rule">Written with AI<\/span><\/div><div class="k-letter">Dear Erika Musterfrau, …<\/div>/)
  assert.match(html, /<p class="k-hint">A fixed rule checks the letter for internal findings before it goes out; in this example it is not sent\.<\/p><\/div><\/section>$/)
  // the order: decision, reason, file note, letter
  assert.ok(html.indexOf('cv-reason') < html.indexOf('file note') && html.indexOf('file note') < html.indexOf('k-letter'))
  // handed over for review, the standard letter
  d.vars.decision = 'review'
  d.vars.customerLetterByAi = false
  html = resultHtml(d)
  assert.match(html, /cv-result warn"[^]*Handed over for review<\/h3>/)
  // the standard letter says what the fixed rule did not let through, in its tag's tooltip and under the letter
  const why = 'The fixed rule replaced the AI draft with this standard text: the draft lacked “Dear” or the claim number, was longer than 1,500 characters, ' +
    'or named an internal finding (forensics, the plate, doubts about the photos), AI, an amount or, for a review, a promise. In this example the letter is not sent.'
  assert.ok(html.includes(`<span class="k-tag" title="${why}">Standard text</span>`))
  assert.ok(html.includes(`<p class="k-hint">${why}</p></div></section>`))
  // a running claim has no result
  assert.equal(resultHtml({ ...d, end: null }), '')
  assert.equal(secs(1600), '1.6 s')
  assert.equal(firstSentence('Released for settlement. The letter follows.'), 'Released for settlement.')
})

test('the phone says what the letter says: approved, under review, or only the letter', async () => {
  const { statusHtml } = await import('../src/phone.js')
  const d = (decision) => ({ end: '2026-12-01T10:00:00Z', vars: { decision, customerLetter: 'Dear Erika Musterfrau, …' } })
  assert.match(statusHtml(d('settle')), />Your claim is approved</)
  assert.match(statusHtml(d('review')), />Your claim is under review</)
  assert.match(statusHtml(d(undefined)), />Your letter is here</)
  assert.doesNotMatch(statusHtml(d('review')), /claim is closed/)
})
