/*
 * Access of the screens to the engine REST API (/engine-rest) and to the simulated claims system
 * (/api/claims-system). One client for both variants of the example:
 * - the page of the Spring Boot application signs in with user name and password (signIn, HTTP Basic);
 * - the embedded forms in the webclient of a CIB seven Run use the token of the user signed in to the webclient
 *   (forms/embedded.js), on the engine REST API of the same Run.
 *
 * Sign-in: the engine checks every request with HTTP Basic against its identity service. The page keeps user name and
 * password only in memory, inside the client created here: no cookie, no localStorage or sessionStorage, a reload
 * asks again. Requests never carry cookies (credentials: 'omit'); that also keeps the browser from showing its own
 * login dialog when the engine answers 401.
 *
 * Variables only from an allowlist: each one is asked for by name (variableNameIn), the call logs of the agent by
 * their fixed prefix. The screens never ask for "all variables" of a case; that would load everything a case carries
 * into the browser, file contents included. Files are only loaded when they are shown.
 */
import { json, parseAgentCalls, parseResults } from './model.js'

const ENGINE = '/engine-rest'
const CLAIMS_SYSTEM = '/api/claims-system'
export const CASE_PROCESS = 'claim-handling'
export const INTAKE_PROCESS = 'claim-intake'
/** The customer's own process: started by the claim, closed by the customer once the claim ended. */
export const MY_CLAIM_PROCESS = 'my-claim'
/** The customer reports a claim in a form; a decision table reads the policy (second way in, beside the intake). */
export const REPORT_PROCESS = 'claim-report'
/** The ways a claim comes in before the case starts. */
const ENTRY_PROCESSES = [INTAKE_PROCESS, REPORT_PROCESS]

/** Variables of a case the screens show. photo1 … photo8: the photos of the claims system and those sent in. */
const CASE_VARIABLES = [
  'claimNumber', 'description', 'caseData', 'claimReport', 'photoFinding', 'licensePlate', 'missingViews', 'photosReal',
  'forensicsFinding', 'damageBoxes', 'views', 'customerMessage', 'receivedPhoto', 'recommendation', 'proposal',
  'decision', 'justification', 'agentOutput', 'customerLetter', 'customerLetterByAi',
  ...Array.from({ length: 8 }, (_, i) => `photo${i + 1}`)
]
/** Variables the list of cases shows. */
const LIST_VARIABLES = ['claimNumber', 'caseData', 'decision']
/** Call log of the agent's AI connector: one variable per model call. */
const AGENT_LOG = 'cibseven-connect-ai-agent_claimAgent~%'
/** Results the agent got from its tools. */
const AGENT_RESULTS = 'adHocAgentResults~%'

export class ApiError extends Error {
  constructor(status, text = '') {
    super(messageFor(status, text))
    this.status = status
    // Optimistic locking of the engine: the agent has just written to the same execution, nothing happened
    this.concurrent = /ENGINE-03005|updated by another transaction concurrently|OptimisticLocking/i.test(text)
  }
}

function messageFor(status, text) {
  if (status === 401) return 'You are not signed in any more. Please sign in again.'
  if (status === 403) return 'You are not authorized to do this.'
  let detail = ''
  try { detail = String(JSON.parse(text)?.message || '') } catch { detail = '' }
  if (detail.length > 300) detail = `${detail.slice(0, 300)} …`
  if (status === 404) return detail || 'Not found – the case may already have moved on.'
  if (status >= 500 && !detail) return 'The application is not responding right now. Please try again in a moment.'
  return detail ? `Error ${status}: ${detail}` : `Error ${status}`
}

/** Runs fn; if the engine reports a concurrent change by the agent, tries again after a short pause (four times at most). */
export async function retryOnLock(fn, pauseMs = 1500) {
  for (let attempt = 1; ; attempt++) {
    try { return await fn() } catch (e) {
      if (attempt >= 4 || !e?.concurrent) throw e
      await new Promise((resolve) => setTimeout(resolve, pauseMs))
    }
  }
}

/** HTTP Basic header; user name and password as UTF-8. */
export function basicAuthorization(userId, password) {
  let binary = ''
  new TextEncoder().encode(`${userId}:${password}`).forEach((b) => { binary += String.fromCharCode(b) })
  return `Basic ${btoa(binary)}`
}

/**
 * Signs in: checks the credentials with the engine (the user's own profile) and returns the client for this user.
 * Wrong credentials, or a user locked after failed attempts, end in an ApiError with status 401.
 */
export async function signIn(userId, password, options = {}) {
  const id = userId.trim()
  const api = createApi({ ...options, userId: id, authorization: basicAuthorization(id, password) })
  const profile = await api.profile()
  const name = [profile?.firstName, profile?.lastName].filter(Boolean).join(' ')
  return { api, user: { id, name: name || id } }
}

/** Business key of a new case: CLAIM-<local time stamp to the millisecond>. */
function businessKey(d = new Date()) {
  const p = (n, w = 2) => String(n).padStart(w, '0')
  return `CLAIM-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${p(d.getMilliseconds(), 3)}`
}

/** Reads a file as Base64 (without the data: prefix). */
export function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

const list = (x) => (Array.isArray(x) ? x : [])
const enc = encodeURIComponent

/**
 * The client of one user.
 *   authorization: the Authorization header (HTTP Basic, or the webclient's token)
 *   engine, claimsSystem: base addresses of the engine REST API and of the claims system (or an async function)
 *   sample: (fileName, api) => URL of a sample photo of the customer's phone (a file of fixtures/)
 */
export function createApi({ userId, authorization, engine = ENGINE, claimsSystem = CLAIMS_SYSTEM, sample = null }) {
  let onUnauthorized = () => {}
  const fileUrls = new Map() // object URL per variable instance and type
  const detailCache = new Map() // per case: call log and variables of the last state

  async function request(method, path, { query, body, accept = 'application/json', raw = false } = {}) {
    const url = engine + path + (query ? `?${new URLSearchParams(query)}` : '')
    const headers = { Authorization: authorization, Accept: accept }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    const res = await fetch(url, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'omit', cache: 'no-store'
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      if (res.status === 401) onUnauthorized()
      throw new ApiError(res.status, text)
    }
    if (raw) return res
    const text = await res.text()
    return text ? JSON.parse(text) : null
  }

  /** Historic variables by name (allowlist); values as stored, files without content. */
  const variables = (filter) => request('POST', '/history/variable-instance', { query: { deserializeValues: false }, body: filter }).then(list)
  const history = (query) => request('GET', '/history/process-instance', { query }).then(list)

  /**
   * Deletes the history of a finished case, of its intake and of the customer's "My claim" (same business key), then
   * checks that all are gone. A "My claim" the customer has not closed yet is canceled first.
   */
  async function removeHistory(instance) {
    // Intakes only via a business key that is set: without one, null === null would hit every intake without a key
    const intakes = instance.businessKey
      ? (await Promise.all(ENTRY_PROCESSES.map((key) => history({ processDefinitionKey: key, processInstanceBusinessKey: instance.businessKey, finished: true })))).flat()
      : []
    const mine = instance.businessKey
      ? await history({ processDefinitionKey: MY_CLAIM_PROCESS, processInstanceBusinessKey: instance.businessKey })
      : []
    for (const m of mine.filter((x) => !x.endTime)) {
      await request('DELETE', `/process-instance/${enc(m.id)}`, { query: { skipCustomListeners: true, skipIoMappings: true } })
        .catch((e) => { if (e.status !== 404) throw e })
    }
    const ids = [instance.id, ...intakes.map((i) => i.id), ...mine.map((m) => m.id)]
    for (const id of ids) {
      await request('DELETE', `/history/process-instance/${enc(id)}`).catch((e) => { if (e.status !== 404) throw e })
    }
    // Check instead of believe: a search, not a single lookup, so that nothing shows up as 404 in the network
    const left = await history({ processInstanceIds: ids.join(',') })
    if (left.length) throw new Error('The case could not be removed completely. Please try again; the rest can also be deleted over the REST API (DELETE /engine-rest/history/process-instance/<id>).')
    detailCache.delete(instance.id)
  }

  /** A historic process instance of the given definition, or an error if it is something else. */
  async function instanceOf(id, key) {
    const instance = await request('GET', `/history/process-instance/${enc(id)}`)
    if (instance?.processDefinitionKey !== key) throw new Error('This is not a claim of this example.')
    return instance
  }

  const resourceUrls = new Map() // object URL per deployment resource

  const api = {
    /** The user of this client. */
    userId,

    /** Called when the engine answers 401 (password changed, user locked or deleted). */
    whenUnauthorized(fn) { onUnauthorized = fn },

    profile: () => request('GET', `/user/${enc(userId)}/profile`),

    /** Open claims in the simulated claims system (without files). */
    async claims() {
      const base = typeof claimsSystem === 'function' ? await claimsSystem() : claimsSystem
      if (!base) throw new ApiError(404, '')
      const res = await fetch(`${base}/claims`, { headers: { Accept: 'application/json' }, credentials: 'omit', cache: 'no-store' })
      if (!res.ok) throw new ApiError(res.status, '')
      return list(await res.json())
    },

    /**
     * The customer reports a claim (process claim-report): policy number, date, place, description and the photos
     * ({ fileName, mimeType, base64 }, at most eight). Returns the business key of the case.
     */
    async reportClaim({ policyNumber, damageDate, damageLocation, description, photos = [] }) {
      const variables = {
        policyNumber: { value: policyNumber, type: 'String' },
        damageDate: { value: damageDate || '', type: 'String' },
        damageLocation: { value: damageLocation || '', type: 'String' },
        description: { value: description || '', type: 'String' }
      }
      photos.slice(0, 8).forEach((p, i) => {
        variables[`photo${i + 1}`] = { value: p.base64, type: 'File', valueInfo: { filename: p.fileName, mimeType: p.mimeType } }
      })
      // The process sets the business key itself; the answer carries it
      const report = await request('POST', `/process-definition/key/${REPORT_PROCESS}/start`, { body: { variables } })
      return { businessKey: report?.businessKey || null, reportId: report?.id || null }
    },

    /**
     * Takes a claim over: starts the intake with the claim number. The control center sets the business key, so it
     * knows the case at once.
     */
    async takeOver(claimNumber) {
      const key = businessKey()
      const intake = await request('POST', `/process-definition/key/${INTAKE_PROCESS}/start`, {
        body: {
          businessKey: key,
          variables: { claimNumber: { value: claimNumber, type: 'String' } }
        }
      })
      return { businessKey: key, intakeId: intake?.id || null }
    },

    /** Business keys of the claims whose "My claim" the customer has not closed yet. */
    async openMyClaims() {
      return new Set((await history({ processDefinitionKey: MY_CLAIM_PROCESS, unfinished: true })).map((p) => p.businessKey))
    },

    /** All claim cases with their status, newest first, plus takeovers that have no case yet. */
    async cases() {
      const [cases, intakes, tasks, incidents] = await Promise.all([
        history({ processDefinitionKey: CASE_PROCESS, sortBy: 'startTime', sortOrder: 'desc' }),
        Promise.all(ENTRY_PROCESSES.map((key) => history({ processDefinitionKey: key, unfinished: true }))).then((x) => x.flat()),
        request('GET', '/task', { query: { processDefinitionKey: CASE_PROCESS } }).then(list),
        request('GET', '/incident', { query: { processDefinitionKeyIn: [CASE_PROCESS, ...ENTRY_PROCESSES].join(',') } }).then(list)
      ])
      const caseKeys = new Set(cases.map((c) => c.businessKey))
      // Takeovers without a case: the intake is still reading, or it has an incident
      const pending = intakes.filter((i) => !caseKeys.has(i.businessKey))
      const ids = [...cases, ...pending].map((p) => p.id)
      const values = {}
      if (ids.length) {
        for (const v of await variables({ processInstanceIdIn: ids, variableNameIn: LIST_VARIABLES })) {
          (values[v.processInstanceId] ||= {})[v.name] = v.value
        }
      }
      const taskOf = new Map(tasks.map((t) => [t.processInstanceId, t]))
      const incidentOf = new Map()
      incidents.forEach((i) => { if (!incidentOf.has(i.processInstanceId)) incidentOf.set(i.processInstanceId, i) })
      return [
        ...cases.map((c) => {
          const v = values[c.id] || {}
          const data = json(v.caseData)
          return {
            key: c.id, id: c.id, businessKey: c.businessKey, start: c.startTime, end: c.endTime,
            claimNumber: v.claimNumber || '', policyHolder: data.policyHolder || '', vehicle: data.vehicle || '',
            task: taskOf.get(c.id) || null, incident: incidentOf.get(c.id) || null,
            finished: !!c.endTime, canceled: /TERMINATED/.test(c.state || ''), decision: v.decision || null
          }
        }),
        ...pending.map((i) => ({
          key: `intake-${i.id}`, id: null, intakeId: i.id, businessKey: i.businessKey, start: i.startTime,
          claimNumber: values[i.id]?.claimNumber || '', takeover: true, incident: incidentOf.get(i.id) || null,
          task: null, finished: false
        }))
      ].sort((a, b) => String(b.start).localeCompare(String(a.start)))
    },

    /**
     * Everything the case view shows. The call log is read again only when it has new entries, the case variables
     * only when something moved in the case (steps, log, results, task, end).
     */
    async caseDetails(id) {
      const [instance, activities, tasks, incidents, results, logCount, mine] = await Promise.all([
        request('GET', `/history/process-instance/${enc(id)}`),
        request('GET', '/history/activity-instance', { query: { processInstanceId: id, sortBy: 'startTime', sortOrder: 'asc' } }).then(list),
        request('GET', '/task', { query: { processInstanceId: id } }).then(list),
        request('GET', '/incident', { query: { processInstanceId: id } }).then(list),
        // Results are Java objects in the engine; it returns them as JSON (deserializeValues)
        request('GET', '/history/variable-instance', { query: { processInstanceId: id, variableNameLike: AGENT_RESULTS } }).then(list),
        request('GET', '/history/variable-instance/count', { query: { processInstanceId: id, variableNameLike: AGENT_LOG } }).then((r) => r?.count || 0),
        // The customer's "My claim" while it is open
        request('GET', '/task', { query: { processDefinitionKey: MY_CLAIM_PROCESS, processVariables: `caseId_eq_${id}` } }).then(list)
      ])
      const cached = detailCache.get(id) || {}
      const agentCalls = cached.logCount === logCount ? cached.agentCalls
        : parseAgentCalls(await request('GET', '/history/variable-instance', {
          query: { processInstanceId: id, variableNameLike: AGENT_LOG, deserializeValues: false }
        }).then(list))
      const state = [activities.length, activities.filter((a) => a.endTime).length, logCount, results.length,
        tasks[0]?.id || '', instance?.endTime || ''].join('|')
      let { vars, files } = cached.state === state ? cached : {}
      if (!vars) {
        vars = {}
        files = {}
        // The newest value per name (local variables such as views exist once per call of the tool)
        const found = await variables({ processInstanceId: id, variableNameIn: CASE_VARIABLES })
        found.sort((a, b) => String(a.createTime).localeCompare(String(b.createTime))).forEach((v) => {
          if (v.type === 'File') files[v.name] = { id: v.id, ...v.valueInfo }
          else vars[v.name] = v.value
        })
        vars.caseData = json(vars.caseData)
      }
      detailCache.set(id, { logCount, agentCalls, state, vars, files })
      return {
        id, businessKey: instance?.businessKey, start: instance?.startTime, end: instance?.endTime, state: instance?.state,
        activities, agentCalls, results: parseResults(results), vars, files,
        task: tasks[0] || null, incident: incidents[0] || null, myClaim: mine[0] || null
      }
    },

    /**
     * Object URL of a file variable (photo, PDF), loaded on first use. type: the content type the object URL gets,
     * whatever type the file was stored with (the claim report opens only as application/pdf).
     */
    async file(variableId, type = '') {
      const key = `${variableId}|${type}`
      if (fileUrls.has(key)) return fileUrls.get(key)
      const res = await request('GET', `/history/variable-instance/${enc(variableId)}/data`, { accept: '*/*', raw: true })
      const url = URL.createObjectURL(type ? new Blob([await res.arrayBuffer()], { type }) : await res.blob())
      fileUrls.set(key, url)
      return url
    },

    /** Customer phone: completes "Upload photos" with the photo as the file variable newPhoto. */
    async sendPhoto(taskId, { fileName, mimeType, base64 }) {
      await retryOnLock(() => request('POST', `/task/${enc(taskId)}/complete`, {
        body: { variables: { newPhoto: { value: base64, type: 'File', valueInfo: { filename: fileName, mimeType } } } }
      }))
    },

    /** The customer closes "My claim" (the engine refuses it while the claim is still running). */
    async closeMyClaim(taskId) {
      await request('POST', `/task/${enc(taskId)}/complete`, { body: { variables: {} } })
    },

    /** A task by its id. */
    task: (taskId) => request('GET', `/task/${enc(taskId)}`),

    /** A variable of the running control center (webclient variant), or null. */
    async controlCenterVariable(name) {
      const center = list(await request('GET', '/process-instance', { query: { processDefinitionKey: 'claims-control-center' } }))[0]
      if (!center) return null
      try {
        return (await request('GET', `/process-instance/${enc(center.id)}/variables/${enc(name)}`, { query: { deserializeValue: false } }))?.value ?? null
      } catch (e) {
        if (e.status === 404 || e.status === 500) return null
        throw e
      }
    },

    /** One variable of a task's scope, or null if it is not there. */
    async taskVariable(taskId, name) {
      try {
        return (await request('GET', `/task/${enc(taskId)}/variables/${enc(name)}`, { query: { deserializeValue: false } }))?.value ?? null
      } catch (e) {
        if (e.status === 404 || e.status === 500) return null
        throw e
      }
    },

    /** Object URL of a resource (such as a sample photo) deployed with the given process definition. */
    async resource(processDefinitionId, name) {
      const key = `${processDefinitionId}|${name}`
      if (resourceUrls.has(key)) return resourceUrls.get(key)
      const definition = await request('GET', `/process-definition/${enc(processDefinitionId)}`)
      const found = list(await request('GET', `/deployment/${enc(definition.deploymentId)}/resources`)).find((r) => r.name === name)
      if (!found) throw new Error(`${name} is not part of the deployment`)
      const res = await request('GET', `/deployment/${enc(definition.deploymentId)}/resources/${enc(found.id)}/data`, { accept: '*/*', raw: true })
      const url = URL.createObjectURL(await res.blob())
      resourceUrls.set(key, url)
      return url
    },

    /** URL of a sample photo of the customer's phone (file name in fixtures/). */
    async sample(fileName) {
      if (!sample) throw new Error('no sample photos')
      return sample(fileName, api)
    },

    /** Decision of the claims handler: claims "Decide claim" for the signed-in user and completes it. */
    async decide(task, decision, justification) {
      if (!['settle', 'review'].includes(decision)) throw new Error(`Unknown decision ${decision}`)
      if (task.assignee && task.assignee !== userId) throw new Error(`This task is assigned to ${task.assignee}.`)
      if (!task.assignee) await retryOnLock(() => request('POST', `/task/${enc(task.id)}/claim`, { body: { userId } }))
      await retryOnLock(() => request('POST', `/task/${enc(task.id)}/complete`, {
        body: {
          variables: {
            decision: { value: decision, type: 'String' },
            justification: { value: justification, type: 'String' }
          }
        }
      }))
    },

    /** Cancels a running case (restart a demo, clear away a case with an incident) and removes it with its history. */
    async cancelCase(id) {
      const instance = await instanceOf(id, CASE_PROCESS)
      if (instance.endTime) throw new Error('The claim has already ended; “Delete claim” removes it.')
      // If the agent is writing to the case right now, the engine reports a concurrent change: then once more
      await retryOnLock(() => request('DELETE', `/process-instance/${enc(id)}`, { query: { skipCustomListeners: true, skipIoMappings: true } }))
        .catch((e) => { if (e.status !== 404) throw e })
      await removeHistory(instance)
    },

    /** Removes a finished case with its history and its intake. A running case is never removed here. */
    async removeCase(id) {
      const instance = await instanceOf(id, CASE_PROCESS)
      if (!instance.endTime) throw new Error('The case is still running and is not removed.')
      await removeHistory(instance)
    },

    /** Removes all finished cases of the list with their history. Returns how many were removed and how many not. */
    async removeFinishedCases(cases) {
      let removed = 0
      let failed = 0
      for (const c of cases.filter((x) => x.id && x.finished)) {
        try { await removeHistory(c); removed++ } catch { failed++ }
      }
      return { removed, failed }
    },

    /** Cancels a takeover on hold (intake with an incident) and removes it with its history. */
    async cancelTakeover(intakeId) {
      const found = await request('GET', `/history/process-instance/${enc(intakeId)}`)
      const instance = await instanceOf(intakeId, ENTRY_PROCESSES.includes(found?.processDefinitionKey) ? found.processDefinitionKey : INTAKE_PROCESS)
      if (!instance.endTime) {
        await request('DELETE', `/process-instance/${enc(intakeId)}`, { query: { skipCustomListeners: true, skipIoMappings: true } })
          .catch((e) => { if (e.status !== 404) throw e })
      }
      await request('DELETE', `/history/process-instance/${enc(intakeId)}`).catch((e) => { if (e.status !== 404) throw e })
      if ((await history({ processInstanceIds: intakeId })).length) throw new Error('The takeover could not be removed. Please try again; it can also be deleted over the REST API (DELETE /engine-rest/history/process-instance/<id>).')
    },

    /** Releases the loaded files (on sign-out). */
    dispose() {
      fileUrls.forEach((url) => URL.revokeObjectURL(url))
      fileUrls.clear()
      resourceUrls.forEach((url) => URL.revokeObjectURL(url))
      resourceUrls.clear()
      detailCache.clear()
    }
  }
  return api
}
