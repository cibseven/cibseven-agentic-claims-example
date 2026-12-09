/*
 * The page of the application: sign-in with a user of the engine, then one page per role — the control
 * center (all claims, the agent's path), the claims handler (the cases to decide) and the customer (her claims on the
 * phone, a new report). The same screens are the forms of the webclient. The password lives only in this page: a
 * reload asks for it again.
 */
import { signIn } from './api.js'
import { t } from './i18n.js'
import { $, creditsHtml, esc } from './ui.js'
import { headerHtml, signInError } from './top.js'
import { deskView } from './desk.js'
import { handlerDesk } from './handler.js'
import { customerDesk } from './customer.js'
// The sample photos of the customer's phone, bundled with the page (unchanged bytes, see samples.js)
import overview from '../../fixtures/s42-overview.jpg'
import overviewEdited from '../../fixtures/s42-overview-edited.jpg'
import overviewBlurred from '../../fixtures/s42-overview-blurred.jpg'
import detail from '../../fixtures/s42-detail.jpg'
import max1 from '../../fixtures/s43-photo1-overview.jpg'
import max2 from '../../fixtures/s43-photo2-detail.jpg'
import max3 from '../../fixtures/s43-photo3-rear-plate.jpg'

const SAMPLE_URLS = {
  's42-overview.jpg': overview, 's42-overview-edited.jpg': overviewEdited, 's42-overview-blurred.jpg': overviewBlurred,
  's42-detail.jpg': detail, 's43-photo1-overview.jpg': max1, 's43-photo2-detail.jpg': max2, 's43-photo3-rear-plate.jpg': max3
}
const sample = async (file) => SAMPLE_URLS[file]

/** The roles, each a page of its own (#control-center, #claims-handler, #customer). */
const ROLES = [
  { id: 'control-center', label: 'role_center', view: (el, s) => deskView(el, s) },
  { id: 'claims-handler', label: 'role_handler', view: (el, s) => handlerDesk(el, s) },
  { id: 'customer', label: 'role_customer', view: (el, s) => customerDesk(el, s) }
]
const roleOf = () => ROLES.find((r) => `#${r.id}` === location.hash) || ROLES[0]

let session = null
let notice = ''
let page = null

export function start(root) {
  document.documentElement.lang = 'en'
  document.title = t('app_title')
  // app: the page of the application, where the lists on the left stay in view (not in the webclient's forms)
  root.className = 'claims app'
  const role = roleOf()
  root.innerHTML = headerHtml(session, ROLES, role) + `<div id="body"></div><footer class="foot">${creditsHtml()}</footer>`
  const out = $('#signOut', root)
  if (out) out.onclick = () => signOut(root, '')
  page?.stop()
  page = null
  if (session) page = role.view($('#body', root), session)
  else signInView(root, $('#body', root))
}

function signOut(root, message) {
  page?.stop()
  page = null
  session?.api.dispose()
  session = null
  notice = message
  start(root)
}

function signInView(root, el) {
  el.innerHTML = `<form class="k-card signin" id="si"><h2>${esc(t('si_title'))}</h2><p class="k-sub">${esc(t('si_sub'))}</p>` +
    `${notice ? `<p class="k-err" role="status">${esc(notice)}</p>` : ''}` +
    `<label class="k-l" for="siUser">${esc(t('si_user'))}</label><input type="text" id="siUser" autocomplete="username" required autofocus>` +
    `<label class="k-l" for="siPass">${esc(t('si_pass'))}</label><input type="password" id="siPass" autocomplete="current-password" required>` +
    // there from the start and empty: a screen reader reads the error out as soon as it is written
    `<div class="k-err" id="siErr" role="alert"></div><button type="submit" class="k-btn" id="siGo">${esc(t('si_go'))}</button>` +
    `<p class="k-hint">${esc(t('si_hint'))}</p></form>`
  $('#si', el).onsubmit = async (e) => {
    e.preventDefault()
    const b = $('#siGo', el)
    b.disabled = true
    b.textContent = t('si_going')
    // emptied first, so that the same error after another failed attempt is read out again
    $('#siErr', el).textContent = ''
    try {
      const s = await signIn($('#siUser', el).value, $('#siPass', el).value, { sample })
      s.api.whenUnauthorized(() => signOut(root, t('si_out')))
      session = s
      notice = ''
      start(root)
    } catch (err) {
      $('#siErr', el).textContent = signInError(err)
      b.disabled = false
      b.textContent = t('si_go')
    }
  }
}

// a role is a page of its own: the address names it, back and forward switch between them
window.addEventListener('hashchange', () => { if (session) start(document.getElementById('app')) })
