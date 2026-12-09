// The app's own page (frontend/index.html): what the forms of the webclient do not have
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { t } from '../src/i18n.js'

test('the name of the app is the title of its page', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  assert.match(html, new RegExp(`<title>${t('app_title')}</title>`))
})
