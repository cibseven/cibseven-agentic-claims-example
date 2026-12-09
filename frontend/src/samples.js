/*
 * The sample photos of the customer's phone: the test photos of claim S-2026-0042 (files of ../fixtures, unchanged
 * bytes: the forensics simulation recognizes the edited one by its bytes, not by its name). Where a photo comes from
 * is up to the variant: the page of the application bundles them (app.js), the forms in the webclient load them from
 * their deployment (forms/embedded.js).
 */
import { photoKind } from './model.js'

export const SAMPLES = [
  { id: 'original', file: 's42-overview.jpg', title: 'fh_original', effect: 'fh_original_e' },
  { id: 'edited', file: 's42-overview-edited.jpg', title: 'fh_edited', effect: 'fh_edited_e' },
  { id: 'blurred', file: 's42-overview-blurred.jpg', title: 'fh_blurred', effect: 'fh_blurred_e' }
]

/**
 * The customer's own report (process claim-report): the two test policies, the claim of the claims system whose data
 * fill the form in for the demo, and the photos sent with it (S-2026-0042: only the close-up, so the agent asks for
 * more; S-2026-0043: the three renderings).
 */
export const POLICIES = [
  { policyNumber: 'POL-0815-TEST', claimNumber: 'S-2026-0042', photos: ['s42-detail.jpg'] },
  { policyNumber: 'POL-4711-TEST', claimNumber: 'S-2026-0043', photos: ['s43-photo1-overview.jpg', 's43-photo2-detail.jpg', 's43-photo3-rear-plate.jpg'] }
]

/** Name of a sample photo in the deployment of the webclient variant. */
export const sampleResource = (file) => `forms/samples/${file}`

/**
 * The name a sample photo is sent under, as a customer's photo: what it shows and "from-customer", like the photo of
 * the phone (overview-from-customer.jpg), never the fixture's name. A name already taken gets a number.
 */
export function uploadName(file, taken = new Set()) {
  const ext = String(file).match(/\.[a-z0-9]+$/i)?.[0].toLowerCase() || '.jpg'
  const base = `${photoKind(file)}-from-customer`
  let name = `${base}${ext}`
  for (let n = 2; taken.has(name); n++) name = `${base}-${n}${ext}`
  taken.add(name)
  return name
}
