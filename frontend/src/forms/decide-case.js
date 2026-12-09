/* global camForm */
// Form of "Decide claim" (decideCase in the agent, decideCaseAfterAgent after it): the claim as in the control center,
// with the decision on top; without the customer’s phone and without cancel or delete
import '../assets/claims.css'
import { caseView } from '../case.js'
import { startForm, taskDone } from './embedded.js'

startForm(camForm, ({ api, task, root }) => {
  caseView(root, { api, id: task.processInstanceId, phone: false, manage: false, onDecided: taskDone, side: false })
})
