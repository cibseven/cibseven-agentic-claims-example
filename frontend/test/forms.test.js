// The webclient variant: the bridge of the embedded forms (token, phone stage of "My claim") and the forms as
// built by build-forms.mjs (`npm run build` runs before `npm test` in the Maven build). Without engine and browser.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { userOfToken } from '../src/forms/embedded.js'
import { phoneStage } from '../src/phone.js'
import { FORMS, OUT } from '../build-forms.mjs'

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

const jwt = (claims) => `Bearer e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`

test('the user of the webclient token, also with letters beyond ASCII; nothing from a broken token', () => {
  assert.equal(userOfToken(jwt({ sub: 'demo', iat: 1 })), 'demo')
  assert.equal(userOfToken(jwt({ sub: 'jürgen' })), 'jürgen')
  assert.equal(userOfToken('Bearer not-a-token'), '')
  assert.equal(userOfToken(''), '')
})

test('the phone after the end: with the close button while "My claim" is open, without it after', () => {
  const ended = { end: '2026-11-24T09:02:12.000Z', task: null, activities: [], results: [], agentCalls: [], vars: {} }
  assert.equal(phoneStage({ ...ended, myClaim: { id: 't1' } }, null), 'status:end:open')
  assert.equal(phoneStage({ ...ended, myClaim: null }, null), 'status:end')
})

test('every form a model names is built, as one piece the webclient can load', () => {
  const models = [...['claim-intake', 'claim-report', 'claim-handling', 'my-claim'].map((m) => path.join(repo, 'diagrams', `${m}.bpmn`)),
    path.join(repo, 'webclient', 'control-center.bpmn')]
  const keys = new Set(models.flatMap((m) => [...fs.readFileSync(m, 'utf8').matchAll(/camunda:formKey="embedded:deployment:forms\/([\w-]+)\.html"/g)].map((x) => x[1])))
  assert.deepEqual([...keys].sort(), FORMS.map((f) => f.name).sort())
  for (const f of FORMS) {
    const file = path.join(OUT, `${f.name}.html`)
    assert.ok(fs.existsSync(file), `${file}: run npm run build first`)
    const html = fs.readFileSync(file, 'utf8')
    assert.equal((html.match(/<script\b/g) || []).length, 1, f.name)
    assert.equal((html.match(/<\/script>/g) || []).length, 1, f.name)
    assert.match(html, /<script cam-script type="text\/form-script">/)
    assert.match(html, new RegExp(`<form role="form" name="${f.form}">`))
    assert.match(html, /id="claimsRoot"/)
    assert.match(html, /\bcamForm\b/)
    assert.doesNotMatch(html, /data:image\//, `${f.name}: photos come from the deployment`)
    assert.ok(html.length < 200 * 1024, `${f.name}: ${Math.round(html.length / 1024)} KB`)
  }
})
