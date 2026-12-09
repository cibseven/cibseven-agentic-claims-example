/*
 * The embedded forms of the webclient variant, built from the same modules as the page of the application: one HTML
 * file per form with its script and style inside (the webclient loads a form as one deployment resource and runs its
 * script with `camForm`), written to ../target/forms. The sample photos of the customer's phone are not bundled: they
 * are deployed beside the forms (webclient/setup.sh) and loaded from there.
 *   node build-forms.mjs          (part of `npm run build`)
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const here = path.dirname(fileURLToPath(import.meta.url))
export const OUT = path.join(here, '..', 'target', 'forms')

/** The forms: file name (as in the formKey embedded:deployment:forms/<name>.html) and the name of its form element. */
export const FORMS = [
  { name: 'control-center', form: 'controlCenter' },
  { name: 'decide-case', form: 'decideCase' },
  { name: 'request-photos', form: 'requestPhotos' },
  { name: 'my-claim', form: 'myClaim' },
  { name: 'report-claim', form: 'reportClaim' }
]

// The webclient puts the form into embedded-forms.html, below it its own Save and Submit: the forms have their own
// buttons and end their task themselves, so the bar goes. The form uses the whole width of the frame.
const FRAME_CSS = '#content>.border-top{display:none!important}#embeddedFormRoot{padding:0!important;max-width:none!important}' +
  '.claims.claims-form{padding:12px 16px 24px}'

const safe = (text, tag) => text.replace(new RegExp(`</${tag}`, 'gi'), `<\\/${tag}`)

async function bundle(name) {
  const result = await build({
    configFile: false,
    logLevel: 'warn',
    root: here,
    publicDir: false,
    build: {
      write: false,
      minify: true,
      lib: { entry: path.join(here, 'src', 'forms', `${name}.js`), formats: ['iife'], name: 'exampleForm', fileName: () => `${name}.js`, cssFileName: name },
      rolldownOptions: { output: { comments: { legal: true, annotation: false, jsdoc: false } } }
    }
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output)
  const js = outputs.filter((o) => o.type === 'chunk').map((o) => o.code).join('\n')
  const css = outputs.filter((o) => o.type === 'asset' && o.fileName.endsWith('.css')).map((o) => String(o.source)).join('\n')
  const other = outputs.filter((o) => o.type === 'asset' && !o.fileName.endsWith('.css')).map((o) => o.fileName)
  if (other.length) throw new Error(`${name}: the form would need more files: ${other.join(', ')}`)
  if (/data:image\//.test(js)) throw new Error(`${name}: an image is bundled into the form; photos come from the deployment`)
  return { js, css }
}

export function formHtml({ name, form }, { js, css }) {
  return `<style>${safe(css + FRAME_CSS, 'style')}</style>\n` +
    `<form role="form" name="${form}">\n<div class="claims claims-form" id="claimsRoot"></div>\n` +
    `<script cam-script type="text/form-script">\n${safe(js, 'script')}\n</script>\n</form>\n`
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(OUT, { recursive: true })
  for (const f of FORMS) {
    const html = formHtml(f, await bundle(f.name))
    fs.writeFileSync(path.join(OUT, `${f.name}.html`), html)
    console.log(`forms/${f.name}.html ${Math.round(html.length / 1024)} KB`)
  }
}
