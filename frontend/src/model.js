/*
 * The business view of a claim case: status, stations, the agent's choices and log, the findings. Pure functions over the
 * data that api.js reads from the engine: no requests and no texts here, the screens put the results into words.
 *
 * A case (d) as caseDetails() in api.js returns it:
 *   id, businessKey, start, end, state       historic process instance of claim-handling
 *   activities                               historic activity instances, oldest first
 *   agentCalls                               one entry per model call of the agent (parseAgentCalls)
 *   results                                  results the agent got from its tools (parseResults)
 *   vars, files                              case variables by name (allowlist), files only as id and name
 *   task, incident                           open user task and incident, if any
 */

/** The agent's tools: the activities of the ad hoc subprocess claimAgent. */
export const TOOLS = ['checkPhotos', 'requestPhotos', 'decideCase', 'completeScope']

/** Instead of a tool the model can just answer: a status update while it waits, the file note at the end. */
export const ANSWER = 'answer'

/** The three views a claim needs, as the photo check names them (missingViews). */
const VIEWS = ['Overview', 'License plate', 'Damage detail']

/**
 * The user tasks in which the claims handler decides: the agent's tool decideCase, and decideCaseAfterAgent, which
 * the process model adds after the agent if it ended without a decision (text answer or a limit).
 */
export const DECISION_TASKS = ['decideCase', 'decideCaseAfterAgent']
const isDecisionTask = (key) => DECISION_TASKS.includes(key)

const ms = (iso) => new Date(iso).getTime()

// ---------- Reading the engine's values ----------

/** A JSON text as object; anything unreadable as {}. Objects pass unchanged. */
export function json(text) {
  if (text && typeof text === 'object') return text
  if (typeof text !== 'string' || !text.trim()) return {}
  try { return JSON.parse(text) } catch { return {} }
}

const sequence = (name) => Number(String(name).split('~').pop()) || 0

/**
 * Results the agent got from its tools (adHocAgentResults~N), in the order of N. By number, not by text: the engine
 * pads N with zeros today, but ~10 must not come before ~9 if it ever does not.
 */
export function parseResults(variables) {
  return variables
    .map((v) => ({ name: v.name, ...json(v.value) }))
    .sort((a, b) => sequence(a.name) - sequence(b.name))
}

/**
 * The agent's model calls from the call log of the AI connector (cibseven-connect-ai-agent_claimAgent~N), oldest
 * first. Every variable holds [request, response] as JSON, sometimes wrapped in a JSON string once more. Of the
 * request only the tools offered, the turn state and the last user message (input) are kept, not the whole
 * conversation (system prompt, earlier messages).
 */
export function parseAgentCalls(variables) {
  return variables
    .flatMap((v) => {
      const events = logEvents(v.value)
      const request = events.find((e) => e && e.type === 'request')
      return events.filter((e) => e && e.type === 'response').map((response) => ({ response, request }))
    })
    .map(({ response, request }) => {
      const state = turnState(request)
      return {
        time: response.timestamp,
        durationMs: response.durationMs || 0,
        model: response.model || '',
        tokens: Number(response.tokens?.total) || 0,
        // The last user message as the model got it (state block and case text), for "full request" on the page
        input: lastUserText(request),
        tools: (response.toolCalls || []).map((c) => ({ name: c.name, args: json(c.arguments) })),
        answer: response.answer || '',
        offered: Array.isArray(request?.tools) ? request.tools.map(String) : [],
        turn: Number.isFinite(state?.turn) ? state.turn : null,
        blocked: Array.isArray(state?.blockedNow) ? state.blockedNow.map(String) : [],
        stillRunning: Array.isArray(state?.stillRunning) ? state.stillRunning.map(String) : [],
        finishedSinceLastTurn: Array.isArray(state?.finishedSinceLastTurn)
          ? state.finishedSinceLastTurn.map((f) => ({ activityId: String(f?.activityId || ''), results: json(f?.results) }))
          : []
      }
    })
    .sort((a, b) => String(a.time).localeCompare(String(b.time)))
}

/** Events of one log variable: the value is JSON, read raw it is a JSON string around that JSON. */
function logEvents(raw) {
  let value = raw
  for (let i = 0; i < 2 && typeof value === 'string'; i++) {
    try { value = JSON.parse(value) } catch { return [] }
  }
  if (Array.isArray(value)) return value
  return value && typeof value === 'object' ? [value] : []
}

function lastUserText(request) {
  const user = (request?.messages || []).filter((m) => m && m.role === 'USER').at(-1)
  return typeof user?.content === 'string' ? user.content : ''
}

/**
 * State of the ad hoc subprocess that CIB seven gives the model in the last user message
 * ("[AD HOC SCOPE STATE …] {json} [END OF AD HOC SCOPE STATE]"): turn, blocked and running tools.
 */
function turnState(request) {
  const text = lastUserText(request)
  const from = text.indexOf('[AD HOC SCOPE STATE')
  const to = text.indexOf('[END OF AD HOC SCOPE STATE]')
  if (from < 0 || to < from) return null
  const state = json(text.slice(text.indexOf('{', from), to).trim())
  return state && typeof state === 'object' ? state : null
}

// ---------- Status ----------

/**
 * Status of a case from the list or from the details (listView), as { key }: takeover, ai, customer, decision,
 * settled, review, canceled or incident. Settled and review are both done: the work goes on in the claims system.
 */
export function status(c) {
  let key = 'ai'
  if (c.incident) key = 'incident'
  else if (c.takeover) key = 'takeover'
  else if (c.canceled) key = 'canceled'
  else if (c.finished) key = c.decision === 'settle' ? 'settled' : 'review'
  else if (c.task?.taskDefinitionKey === 'requestPhotos') key = 'customer'
  else if (isDecisionTask(c.task?.taskDefinitionKey)) key = 'decision'
  return { key }
}

/** The details mapped onto the fields of a list entry, so that status() works for both. */
export function listView(d) {
  const finished = !!d.end
  return { incident: d.incident, finished, canceled: finished && d.state !== 'COMPLETED', decision: d.vars.decision, task: d.task }
}

const instances = (activities, id) => activities.filter((a) => a.activityId === id)
  .sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)))
const completed = (activities, id) => instances(activities, id).filter((a) => a.endTime)
const running = (activities, id) => activities.some((a) => a.activityId === id && !a.endTime)

/**
 * What "Request photos" brought: photo, deadline, noFile or unclear. What counts is where the chain ended (endedAt in
 * the result for the agent): at the timer noPhotosWithin7Days the deadline expired; at addPhoto, receivedPhoto tells
 * whether a photo came (photoN) or the task was completed without a file ("no photo …"). Without endedAt (turn state
 * of the agent) only the text of receivedPhoto is left; the deadline then shows in its wording. Anything unclear does
 * not count as a photo.
 */
export function customerResult(receivedPhoto = '', endedAt = '') {
  const r = String(receivedPhoto || '')
  if (endedAt === 'noPhotosWithin7Days') return 'deadline'
  if (/^photo\d+$/.test(r)) return 'photo'
  if (/^no photo/i.test(r)) return endedAt === 'addPhoto' || !/(did not answer|within \d+ days)/i.test(r) ? 'noFile' : 'deadline'
  return 'unclear'
}

/**
 * The five stations of a case (received, ai, customer, decision, end), each with its state: done, active, todo or
 * skipped, and what its caption needs: where the claim came from (from: system when the claims system sent its claim
 * report, else claim), how many photo checks ran and whether the agent ended without one, whether the customer was
 * asked and what came of it (result as customerResult, null while waiting), whether the agent handed over without
 * asking (handedOver), and how the case ended (outcome: settle, review or canceled).
 */
export function stations(d) {
  const a = d.activities
  const st = status(listView(d)).key
  const submitted = a.some((x) => isDecisionTask(x.activityId))
  const decided = DECISION_TASKS.some((k) => completed(a, k).length)
  const deciding = DECISION_TASKS.some((k) => running(a, k))
  const requested = a.some((x) => x.activityId === 'requestPhotos')
  // "Request photos" ends with "Add photo" or at the timer; until its result for the agent is there, the history shows it
  const answered = d.results.some((r) => r.activityId === 'requestPhotos') ||
    a.some((x) => x.activityId === 'noPhotosWithin7Days') || completed(a, 'addPhoto').length > 0
  const customerDone = answered && !running(a, 'requestPhotos')
  const last = d.results.filter((r) => r.activityId === 'requestPhotos').at(-1)
  const result = !customerDone ? null
    : last ? customerResult(last.values?.receivedPhoto, last.endedAt)
      : a.some((x) => x.activityId === 'noPhotosWithin7Days') ? 'deadline' : customerResult(d.vars?.receivedPhoto, 'addPhoto')
  const finished = !!d.end
  return [
    { key: 'received', state: 'done', from: d.files?.claimReport ? 'system' : 'claim' },
    {
      key: 'ai', state: submitted || finished || st === 'customer' ? 'done' : 'active',
      checks: instances(a, 'checkPhotos').length, agentEnded: completed(a, 'claimAgent').length > 0
    },
    {
      key: 'customer', state: requested ? (customerDone ? 'done' : 'active') : (submitted || finished ? 'skipped' : 'todo'),
      asked: requested, result, handedOver: a.some((x) => x.activityId === 'decideCase')
    },
    { key: 'decision', state: decided ? 'done' : (deciding ? 'active' : 'todo') },
    // After the decision the agent writes the file note, then the AI the letter: active until the case ends
    {
      key: 'end', state: finished ? 'done' : (decided ? 'active' : 'todo'),
      outcome: !finished ? null : st === 'canceled' ? 'canceled' : d.vars?.decision === 'settle' ? 'settle' : 'review'
    }
  ]
}

// ---------- The agent's choices ----------

// Tools that hand over to a person, whose user task has the tool's id: who that person is
const PEOPLE = { requestPhotos: 'customer', decideCase: 'handler' }

/**
 * The agent's choices: columns = the tools the model was offered (by its call log) and ANSWER; rows = the model calls,
 * grouped by rounds (turns of the agent), each round with what started it. A tool that asks a person adds a row for
 * that person's step at the end of its round. Per call: what it chose and what was locked (blockedNow of CIB seven);
 * everything else offered was available. Only what the log and the history show.
 */
export function decisionPath(d, nowMs = Date.now()) {
  const offered = [...new Set(d.agentCalls.flatMap((c) => c.offered || []))]
  const chosen = d.agentCalls.flatMap((c) => c.tools.map((x) => x.name))
  const columns = [...new Set([...(offered.length ? offered : TOOLS), ...chosen]), ANSWER]
  // CIB seven reports a finished tool under its id, also when the chain ended at the script or the timer; how it
  // ended is in the n-th result of that tool (same order)
  const used = {}
  const started = (f) => {
    const n = (used[f.activityId] = (used[f.activityId] || 0) + 1)
    const r = d.results.filter((x) => x.activityId === f.activityId)[n - 1]
    if (f.activityId === 'requestPhotos') {
      return { activity: f.activityId, result: customerResult(r?.values?.receivedPhoto ?? f.results?.receivedPhoto, r?.endedAt) }
    }
    if (f.activityId === 'decideCase') return { activity: f.activityId, decision: r?.values?.decision ?? f.results?.decision ?? '' }
    return { activity: f.activityId }
  }
  const groups = []
  let previous = d.start
  // People's steps a tool of this round asked for; they end the round, after "I am waiting …"
  let open = []
  const asked = {}
  const closeRound = () => {
    const hadPerson = open.length > 0
    if (hadPerson) groups.at(-1).rows.push(...open)
    open = []
    return hadPerson
  }
  d.agentCalls.forEach((c, i) => {
    const round = c.turn ?? groups.at(-1)?.round ?? 1
    if (!groups.length || groups.at(-1).round !== round) {
      const afterPerson = closeRound()
      const first = !groups.length
      const waitMs = ms(c.time) - (c.durationMs || 0) - ms(previous)
      groups.push({
        round,
        start: first,
        trigger: first ? [] : (c.finishedSinceLastTurn || []).map(started),
        // The waiting time for a person is in that person's row, not once more on the round
        waitMs: !first && !afterPerson && waitMs >= 1000 ? waitMs : 0,
        rows: []
      })
    }
    c.tools.forEach((x) => { const p = personRow(d, x.name, asked, nowMs); if (p) open.push(p) })
    groups.at(-1).rows.push({
      kind: 'call',
      nr: i + 1,
      call: c,
      chosen: c.tools.length ? c.tools.map((x) => x.name) : [ANSWER],
      locked: c.blocked || [],
      // The last answer of a finished case is the file note
      note: !c.tools.length && !!d.end && i === d.agentCalls.length - 1
    })
    previous = c.time
  })
  closeRound()
  return { columns, groups }
}

/**
 * The step of a person after a tool call: when it started and ended and how long it took (history), and what came of it
 * (the tool's result: the customer's photo, the claims handler's decision and reason).
 */
function personRow(d, name, asked, nowMs) {
  const who = PEOPLE[name]
  if (!who) return null
  const n = (asked[name] = (asked[name] || 0) + 1)
  const step = instances(d.activities, name)[n - 1] || null
  const result = d.results.filter((r) => r.activityId === name)[n - 1] || null
  const values = result?.values || {}
  const waiting = step ? !step.endTime : !result && d.task?.taskDefinitionKey === name
  return {
    kind: 'person',
    who,
    tool: name,
    waiting,
    start: step?.startTime || null,
    end: step?.endTime || null,
    ms: step?.startTime ? Math.max(0, (step.endTime ? ms(step.endTime) : nowMs) - ms(step.startTime)) : 0,
    result: who === 'customer' ? customerResult(values.receivedPhoto, result?.endedAt) : '',
    photo: who === 'customer' && /^photo\d+$/.test(values.receivedPhoto || '') ? values.receivedPhoto : '',
    decision: who === 'handler' ? values.decision || '' : '',
    justification: values.justification || ''
  }
}

// ---------- The agent's log ----------

const viewList = (text) => String(text || '').split(',').map((x) => x.trim()).filter(Boolean)
const samePlate = (a, b) => String(a).replace(/[\s-]/g, '').toUpperCase() === String(b).replace(/[\s-]/g, '').toUpperCase()

/** What came of a tool, from its result for the agent: the tone (ok, warn, bad) and the values the screen names. */
function outcome(name, result, d) {
  const v = result.values || {}
  if (name === 'checkPhotos') {
    const missing = viewList(v.missingViews)
    const fo = forensics(v.forensicsFinding)
    const notReal = v.photosReal === false || v.photosReal === 'false'
    const policy = d.vars?.caseData?.contractLicensePlate
    const plateOk = v.licensePlate && policy ? samePlate(v.licensePlate, policy) : null
    const bad = notReal || plateOk === false || (fo?.tone === 'warning' && !fo.outage)
    return { tone: bad ? 'bad' : missing.length || fo?.outage ? 'warn' : 'ok', missing, plate: v.licensePlate || '', plateOk, forensics: fo, notReal }
  }
  if (name === 'requestPhotos') {
    const customer = customerResult(v.receivedPhoto, result.endedAt)
    return { tone: customer === 'photo' ? 'ok' : 'warn', customer }
  }
  if (name === 'decideCase') return { tone: v.decision === 'settle' ? 'ok' : 'warn', decision: v.decision || '', justification: v.justification || '' }
  return { tone: 'ok' }
}

/**
 * The agent's log for the panel beside the claim: how often it chose each tool (every tool it was offered, unused
 * ones with 0), how many model calls it made and their summed answer time (modelMs, without the waiting for people),
 * and its timeline: the takeover, every tool it chose with what came of it (outcome, the time of the step in the
 * history) or who it waits for, its answers while it waited, an answer before any tool, the file note, and the process
 * model's hand-over after the agent. Results and history steps belong to the calls of the same tool in their order;
 * each entry of a model call names its index in d.agentCalls (call). Only data here; the screens put it into words.
 */
export function agentLog(d) {
  const offered = [...new Set(d.agentCalls.flatMap((c) => c.offered || []))]
  const chosen = d.agentCalls.flatMap((c) => c.tools.map((x) => x.name))
  const tools = [...new Set([...(offered.length ? offered : TOOLS), ...chosen])]
    .map((name) => ({ name, n: chosen.filter((x) => x === name).length }))
  const modelMs = d.agentCalls.reduce((s, c) => s + (c.durationMs || 0), 0)
  // The agent is done when its subprocess ended or it chose "Finish": its last plain answer is then the file note
  const finished = !!d.end || completed(d.activities, 'claimAgent').length > 0 || chosen.includes('completeScope')
  const count = {}
  const entries = [{ kind: 'start', time: d.start }]
  let newest = null
  d.agentCalls.forEach((c, i) => {
    if (!c.tools.length) {
      const text = String(c.answer || '').trim()
      if (!text) return
      if (finished && i === d.agentCalls.length - 1) entries.push({ kind: 'note', time: c.time, call: i, text })
      else if (newest) newest.answers.push(text)
      else entries.push({ kind: 'answer', time: c.time, call: i, text })
      return
    }
    c.tools.forEach((x) => {
      const nr = (count[x.name] = (count[x.name] || 0) + 1)
      const result = d.results.filter((r) => r.activityId === x.name)[nr - 1] || null
      const step = instances(d.activities, x.name)[nr - 1] || null
      // A person's task of this tool that is open now: the agent waits for that person
      const waiting = !result && PEOPLE[x.name] && d.task?.taskDefinitionKey === x.name ? PEOPLE[x.name] : null
      newest = {
        kind: 'tool', time: c.time, call: i, name: x.name, nr, args: x.args || {},
        outcome: result ? outcome(x.name, result, d) : null,
        stepEnd: step?.endTime || null,
        stepMs: step?.startTime && step.endTime ? Math.max(0, ms(step.endTime) - ms(step.startTime)) : 0,
        waiting,
        running: x.name !== 'completeScope' && !result && !waiting && !d.end,
        answers: []
      }
      entries.push(newest)
    })
  })
  // Not a tool: the process model passes the claim to the claims handler after the agent ended without a decision
  instances(d.activities, 'decideCaseAfterAgent').forEach((a) => {
    entries.push({
      kind: 'handover', time: a.startTime, stepEnd: a.endTime || null,
      stepMs: a.endTime ? Math.max(0, ms(a.endTime) - ms(a.startTime)) : 0,
      waiting: a.endTime ? null : 'handler',
      outcome: a.endTime ? { tone: d.vars?.decision === 'settle' ? 'ok' : 'warn', decision: d.vars?.decision || '', justification: d.vars?.justification || '' } : null
    })
  })
  return { tools, calls: d.agentCalls.length, modelMs, entries }
}

// ---------- Findings ----------

/** Forensics finding as tone (success or warning), the photos it flags, and whether the service was out. */
export function forensics(text) {
  if (!text) return null
  // If the service fails, the case continues; the finding says so instead of claiming "no anomalies"
  if (/unreachable|not readable|no finding/i.test(text)) return { tone: 'warning', photos: [], outage: true }
  const names = (String(text).match(/Note:\s*(photo\d+(?:,\s*photo\d+)*)/i)?.[1] || '').split(/,\s*/).filter(Boolean)
  return { tone: /Note:/i.test(text) ? 'warning' : 'success', photos: names, outage: false }
}

/** Which of the three views are there? After the latest check; "pending" before the first one. */
export function views(d) {
  const checks = d.results.filter((r) => r.activityId === 'checkPhotos')
  if (!checks.length) return VIEWS.map((name) => ({ name, state: 'pending' }))
  const list = (r) => viewList(r.values?.missingViews)
  const missing = list(checks.at(-1))
  const before = list(checks[0])
  return VIEWS.map((name) => ({
    name,
    state: missing.includes(name) ? 'missing' : 'ok',
    sentIn: !missing.includes(name) && before.includes(name)
  }))
}

/** License plate on the photos against the one on the policy: true, false or null (cannot be checked). */
export function plateMatches(d) {
  const read = d.vars.licensePlate
  const policy = d.vars.caseData?.contractLicensePlate
  if (!read || !policy) return null
  return samePlate(read, policy)
}

/** Kind of a photo from its file name: overview, detail, rear or photo. */
export function photoKind(fileName = '') {
  const n = String(fileName || '').toLowerCase()
  if (n.includes('overview')) return 'overview'
  if (n.includes('detail')) return 'detail'
  if (n.includes('plate') || n.includes('rear')) return 'rear'
  return 'photo'
}

/** The photos of the case in the order photo1, photo2, … with their kind and whether the customer sent them in. */
export function photos(d) {
  // All photos sent in, not only the last one: after two requests, or a second one without a photo, the earlier
  // photo keeps its mark
  const sentIn = new Set([d.vars.receivedPhoto, ...d.results.filter((r) => r.activityId === 'requestPhotos').map((r) => r.values?.receivedPhoto)]
    .filter((n) => /^photo\d+$/.test(n || '')))
  return Object.entries(d.files)
    .filter(([name]) => /^photo\d+$/.test(name))
    .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
    .map(([name, f]) => ({ name, id: f.id, fileName: f.filename, kind: photoKind(f.filename), sentIn: sentIn.has(name) }))
}

/**
 * The AI's boxes around the damage, per photo, numbered across all photos. The values come in thousandths of the
 * image width and height; percentages go out, for CSS. Anything unreadable is left out; only photos of the case count.
 */
export function damageBoxes(d) {
  let list = d?.vars?.damageBoxes
  if (typeof list === 'string') {
    try { list = JSON.parse(list) } catch { list = [] }
  }
  if (!Array.isArray(list)) return {}
  const known = new Set(Object.keys(d?.files || {}).filter((n) => /^photo\d+$/.test(n)))
  const perPhoto = {}
  let nr = 0
  for (const b of list) {
    const box = Array.isArray(b?.box) ? b.box.map(Number) : []
    if (!known.has(b?.photo) || box.length !== 4 || box.some((x) => !Number.isFinite(x))) continue
    const [left, top, right, bottom] = box.map((x) => Math.min(1000, Math.max(0, x)))
    if (right - left < 5 || bottom - top < 5) continue
    ;(perPhoto[b.photo] ||= []).push({
      nr: ++nr, part: String(b.part || '').slice(0, 60),
      // How sure the AI is of this box, when the model says so (sure: false draws it dashed); otherwise null
      sure: typeof b.sure === 'boolean' ? b.sure : null,
      x: left / 10, y: top / 10, w: (right - left) / 10, h: (bottom - top) / 10
    })
  }
  return perPhoto
}

// ---------- Decision ----------

/**
 * The agent's proposal for the "recommended" badge. The tool parameter proposal (settle | review) counts. Only
 * without it is the text of the recommendation read, cautiously; in case of doubt null.
 */
export function recommended(proposal = '', text = '') {
  const p = String(proposal).trim().toLowerCase()
  if (p === 'settle' || p === 'review') return p
  const t = String(text).toLowerCase().replace(/no (anomalies|findings)/g, '')
  const review = /review|clarif|manual|edit|anomal|mismatch|does not match|differs/.test(t)
  const settle = /settle|settlement|release|approve/.test(t)
  if (review && !settle) return 'review'
  if (settle && !review) return 'settle'
  return null
}

/**
 * The recommendation's text without a lead of its own ("Review advised: …", "Settle – …"): the screen writes the lead
 * after the proposal, so it does not appear twice. Proposal and text are two parameters of the tool; if the lead in
 * the text says the opposite of the proposal, the text stays as it is and contradiction is set: then the person
 * decides without a preset.
 */
export function recommendationText(proposal, text = '') {
  const s = String(text)
  const m = proposal === 'review' || proposal === 'settle'
    ? s.match(/^\s*(review|settle(?:ment)?|recommendation)(?:\s+(?:is\s+)?(?:recommended|advised|suggested))?\s*[:–—-]\s*/i)
    : null
  if (!m) return { text: s.trim(), contradiction: false }
  const direction = /^review/i.test(m[1]) ? 'review' : /^settle/i.test(m[1]) ? 'settle' : proposal
  if (direction !== proposal) return { text: s.trim(), contradiction: true }
  return { text: s.slice(m[0].length).trim(), contradiction: false }
}
