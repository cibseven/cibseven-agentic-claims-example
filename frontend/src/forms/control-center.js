/* global camForm */
// Form of the task "AI claims control center": the control center of the page, in the webclient
import '../assets/claims.css'
import { deskView } from '../desk.js'
import { startForm } from './embedded.js'

startForm(camForm, ({ api, root }) => { deskView(root, { api, side: false }) }, { claimsSystemVariable: 'claimsSystemUrl' })
