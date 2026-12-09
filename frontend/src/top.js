/*
 * The head of the application's page and what its sign-in says, as plain functions (app.js draws them; it bundles
 * the sample photos, so the tests read these from here).
 */
import { t } from './i18n.js'
import { esc } from './ui.js'

/**
 * The page's head: the app's name as its h1, the roles (each { id, label }) once signed in, the "Demo" tag with what is
 * simulated and what is real, the link to how it works, the user and Sign out.
 */
export function headerHtml(session, roles, role) {
  return `<header class="top"><div class="brand"><h1>${esc(t('app_title'))}</h1><small>${esc(t('app_sub'))}</small></div>` +
    (session ? `<nav class="k-seg roles">${roles.map((r) => `<a href="#${r.id}" class="${r === role ? 'on' : ''}">${esc(t(r.label))}</a>`).join('')}</nav>` : '') +
    `<div class="top-side"><span class="k-demo-note" title="${esc(t('demo_real'))}"><span class="k-tag sim">${esc(t('demo_tag'))}</span> ` +
    `${esc(t('demo_note'))}<span class="k-sr"> ${esc(t('demo_real'))}</span></span><a href="/overview.html">${esc(t('how'))}</a>` +
    `${session ? `<span class="who">${esc(session.user.name)} <button type="button" class="k-link" id="signOut">${esc(t('sign_out'))}</button></span>` : ''}</div></header>`
}

/**
 * Why the sign-in failed: only the engine's 401 is about user, password and the lockout after failed attempts;
 * anything else (the engine down, no network) is said as it is.
 */
export function signInError(err) {
  return err?.status === 401 ? t('si_bad') : t('si_failed', { m: err?.message || String(err) })
}
