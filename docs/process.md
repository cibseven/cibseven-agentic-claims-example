# Process models

For process developers: what is in `diagrams/`, how the AI agent works in the model, and where its guardrails live in the model.

The models open in the CIB seven Modeler and use the element templates of the AI agent:

- **In the webclient of CIB seven Run 3.0.0**, the Modeler is switched on with the AI agent's templates
  ([docs/webclient.md](webclient.md#the-models-in-the-modeler)).
- **In a desktop modeler**, copy the templates from Run's folder `configuration/element-templates` into
  `.camunda/element-templates/` next to the models.

The reference: [Ad hoc sub-process](https://docs.cibseven.org/manual/latest/reference/bpmn20/subprocesses/ad-hoc-subprocess/)
and [AI agent connector](https://docs.cibseven.org/manual/latest/reference/connect/ai-agent-connector/) in the CIB seven
documentation.

## Four processes and one decision table

| File | Process | Who starts it |
|---|---|---|
| `claim-intake.bpmn` | **Claim intake**: reads the claim from the claims system (HTTP) and passes it on | the claims system; here, by REST with the claim number |
| `claim-report.bpmn` | **Claim report by the customer**: the customer reports the claim herself; a decision table finds her policy | the customer, with a form |
| `policies.dmn` | table **Policy**: from the policy number, the owner, the car and the plate number on the policy | the step "Read policy" |
| `claim-handling.bpmn` | **Claim handling with AI agent**: the claim itself | the message `ClaimReported` from either of the two entries |
| `my-claim.bpmn` | **My claim**: the claim from the customer's point of view, with the letter at the end | the claim, when it starts |

Both entries end the same way: with the message event `ClaimReported` and the same variables
(`claimNumber`, `caseData`, `description`, photos `photo1` … `photoN`, `photoCount`, `documentNames`). So the claim
does not care where it came from.

## The claim: agent, human decision, letter

```
Claim reported → [ Claim agent ] → Decided by the claims handler? ─ yes ─→ ◇ → Write letter to customer → Check letter → Claim handled
                                        │ no                            ↑
                                        └→ Decide claim (outside the agent)
```

**Claim agent** is an ad hoc subprocess with the CIB seven AI agent template. Its activities are the agent's tools. On
each turn the language model gets the instruction, the state of the claim and the list of available tools, and chooses the next
step. The model has no fixed order: the agent chooses it.

Two things decide how well the agent uses a tool:

- **What a tool does**, the agent learns from the activity's name and its **Documentation** (the first 500
  characters), so write there what the tool is for and when to use it.
- **What a tool returns**, the agent sees only as the activity declares it: its output mappings (for a user task
  without them, its form fields). A result that is not declared does not reach it.

| Tool | What it does |
|---|---|
| **Check photos** | subprocess: the AI looks at which views the photos show and whether the photos are real; the AI marks damage with boxes; image forensics checks the photos for editing |
| **Upload photos (customer)** | task for the customer: the agent asks for the missing views, the customer sends photos. After 7 days without an answer, it goes on without photos |
| **Decide claim** | task for the claims handler: the agent hands over the claim with a recommendation, the human decides: `settle` or `review` |

After the decision, the AI writes the letter to the customer, and a fixed rule without AI checks it.

## Where the guardrails live in the model

The agent's guardrails are not in code but in the model. You can see them in the Modeler, and the tests check them on both claims.

- **Only these three tools.** The agent calls only the activities of its subprocess and "finish". The engine rejects a
  tool that does not exist.
- **Limits.** No more than 10 turns and 15 model calls. At the limit the subprocess ends, and the human decides from there.
- **"Decide claim" waits.** While the photo check is running or the customer is being waited for, the claim cannot be handed over for a decision.
- **Only a human decides.** The decision is a field of the claims handler's task; the model does not set it. The start of the claim, the customer's answer and
  a new photo check erase the earlier decision; each presentation of the claim needs its own decision.
- **No decision, no letter.** If the agent finishes without a valid decision (it did not hand the claim over, or the
  decision was erased by a later photo check), the gateway "Decided by the claims handler?" leads to "Decide claim"
  outside the agent. That task can be completed only with settle or review, over REST too: a listener refuses
  anything else and the task stays open. Then the letter follows.
- **AI without the agent.** The view check, the damage boxes and the letter are ordinary service steps with AI: one call, one
  answer, no tools. On failure, two attempts with a 5-second pause (R2/PT5S), then an incident.
- **The letter rule.** "Check letter" keeps the AI letter only if it starts with "Dear ", names the claim number,
  is no longer than 1500 characters and does not mention internal findings (image forensics, editing, generated or rendered
  images, the plate number), AI or amounts, and, when the claim goes to review, promises nothing. Otherwise the standard
  letter is sent. The AI letter is marked: "This letter was written with the support of AI".
- **Who takes a task.** "Decide claim" has the candidate group `handlers`, the customer's tasks have `customers`. On CIB
  seven Run only that group sees and completes the task, so the customer cannot decide her own claim.
- **The customer's report takes only the form's fields.** The start of "Claim report by the customer" keeps the policy number, date,
  place, description and photos `photo1` … `photo8` (JPEG or PNG, up to 10 MB) and silently drops everything else. A wrong value
  under these names: the report is not accepted. The process sets the claim number and the business key.

## The same claim without an agent

[`docs/how-it-works/comparison/claim-handling-without-agent.bpmn`](how-it-works/comparison/claim-handling-without-agent.bpmn)
models the same claim as classic BPMN, with the recommendation from the decision table
[`claim-recommendation.dmn`](how-it-works/comparison/claim-recommendation.dmn). Both are for comparison only and are not
deployed; a test keeps the letter rule of both the same. They are the second picture on the "How it works" page.

| Task | With the agent | Without an agent |
|---|---|---|
| Order of the steps | The language model picks the next tool | Gateways "photos complete?", "request possible?", "photo received?" and a loop back to the check |
| At most two requests to the customer | A sentence in the instruction | A counter and a gateway condition |
| Request to the customer | Written by the language model | A fixed text with the missing views |
| Recommendation | Language model, from the photo finding and the forensics finding | Decision table from the missing views and a forensics flag; it cannot read the free-text photo finding |
| File note | Summary by the language model | A fixed text |
| Photo check, decision, letter | The same steps in both models | The same steps in both models |

The pictures of the models on that page are drawn from the models; when you change a model, update them by hand.

## What you can change in the Modeler

| What | Where |
|---|---|
| the instruction to the agent and its first message | "Claim agent" → connector inputs `instruction` and `message` |
| the limits of turns and calls | "Claim agent" → properties `cibseven.agentic.maxTurns` and `cibseven.agentic.maxModelCalls` |
| the customer's response time | timer "No photos within 7 days" |
| what the letter rule looks for | script "Check letter" |
| policies | table `policies.dmn` |

The language model and its address are not set in the models: only in the engine configuration (`OPENAI_BASE_URL`, `OPENAI_API_KEY`,
`CIBSEVEN_CONNECT_AI_AGENT_DEFAULT_MODEL`).

## Verify

`mvn verify` runs both claims through the models in full on the embedded engine. A fake model inside the test answers instead of the language model,
so the tests need no key and the build costs nothing. The tests check the guardrails in the list above and the letter rule on example phrases.
