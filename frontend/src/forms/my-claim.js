/* global camForm */
// Form of "My claim" (process my-claim): the customer's phone for their claim (caseId); a photo the agent asks for can
// be sent from here too; "Read, close" ends the task once the claim ended
import '../assets/claims.css'
import { customerView } from '../customer.js'
import { startForm, taskDone } from './embedded.js'

startForm(camForm, async ({ api, task, root }) => {
  customerView(root, { api, id: await api.taskVariable(task.id, 'caseId'), onClosed: taskDone })
})
