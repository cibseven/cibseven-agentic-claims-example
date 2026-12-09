/* global camForm */
// Start form of "Customer reports a claim" (process claim-report): the report screen of the customer's phone; it starts
// the process itself and closes the form
import '../assets/claims.css'
import { reportPanel } from '../report.js'
import { startForm, taskDone } from './embedded.js'

startForm(camForm, ({ api, root }) => { reportPanel(root, { api, onStarted: taskDone }) })
