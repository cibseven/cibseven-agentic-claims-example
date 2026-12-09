/* global camForm */
// Form of "Upload photos (customer)": the customer's phone with the agent's request; sending the photo ends the task
import '../assets/claims.css'
import { customerView } from '../customer.js'
import { startForm, taskDone } from './embedded.js'

startForm(camForm, ({ api, task, root }) => {
  customerView(root, { api, id: task.processInstanceId, onSent: taskDone })
})
