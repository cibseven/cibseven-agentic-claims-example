/*
 * The bridge of the embedded forms in the webclient of a CIB seven Run (the webclient variant of the example). A form
 * is the same screen as on the page of the Spring Boot application, built from the same modules, with the same client
 * (api.js): on the engine REST API of the same Run, with the token of the user signed in to the webclient (the form
 * never sees a password). A form ends its task itself and tells the webclient, which then closes it like after its own
 * Submit; the webclient's own Save and Submit buttons are hidden (build-forms.mjs). Under every form the credits of the
 * photos it can show.
 */
import { createApi } from '../api.js'
import { t } from '../i18n.js'
import { sampleResource } from '../samples.js'
import { creditsHtml, esc } from '../ui.js'

/** The engine REST API of the Run that serves the webclient. */
export const ENGINE_REST = '/engine-rest'

/** The user id in the webclient's token ("Bearer <header>.<payload>.<signature>"); checking it is the server's job. */
export function userOfToken(authorization = '') {
  const payload = String(authorization).replace(/^Bearer\s+/i, '').split('.')[1]
  if (!payload) return ''
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const bytes = Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), (c) => c.charCodeAt(0))
    const claims = JSON.parse(new TextDecoder().decode(bytes))
    return String(claims.sub || '')
  } catch {
    return ''
  }
}

/** Tells the webclient that the form's task is done: it closes the form and refreshes its list, as after its Submit. */
export function taskDone() {
  window.parent.postMessage({ method: 'completeTask' }, window.location.origin)
}

/**
 * Starts a form: the client for the signed-in user, the form's task (none for a start form), then draw({ api, task,
 * root }). The sample photos of the customer's phone come from the deployment of the form; the claims system of the
 * list of new claims from a variable of the form's process (claimsSystemVariable), for a start form from the running
 * control center.
 */
export async function startForm(camForm, draw, { claimsSystemVariable = 'claimsSystemUrl', rootId = 'claimsRoot' } = {}) {
  const root = document.getElementById(rootId)
  try {
    const headers = camForm?.client?.http?.config?.headers || {}
    const authorization = headers.authorization || headers.Authorization || ''
    let task = null
    let definitionId = camForm?.processDefinitionId || null
    const api = createApi({
      userId: userOfToken(authorization),
      authorization,
      engine: ENGINE_REST,
      claimsSystem: () => (task ? api.taskVariable(task.id, claimsSystemVariable) : api.controlCenterVariable(claimsSystemVariable)),
      sample: (file, client) => client.resource(definitionId, sampleResource(file))
    })
    if (camForm?.taskId) {
      task = await api.task(camForm.taskId)
      definitionId = task.processDefinitionId
    }
    await draw({ api, task, root })
    root.insertAdjacentHTML('afterend', `<footer class="foot">${creditsHtml()}</footer>`)
  } catch (err) {
    root.innerHTML = `<div class="k-card"><div class="k-err" role="alert">${esc(t('err_form', { m: err.message }))}</div></div>`
  }
}
