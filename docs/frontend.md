# What the screens read from the engine and what they write to it

The screens (the pages of the embedded variant and the webclient forms) work only through the engine's REST API and the simulated claims system. This list is the boundary between the process and the interface: you can change the models as long as it stays accurate.

## What they read

| What | From where | What for |
|---|---|---|
| claims | history of the processes `claim-handling`, `claim-intake`, `claim-report`, `my-claim` | the list of claims and where each one stands |
| claim variables, by name only | history of the claim variables | data, findings, decision, letter |
| model calls by the agent | variables `cibseven-connect-ai-agent_claimAgent~N` (JSON, one per call) | the agent's path in two views: "Steps", the steps in order, and "Choices", a table of model calls × tools: what was available, what was blocked, what was chosen |
| what the tools returned | variables `adHocAgentResults~N` | the answers to the agent's steps |
| steps of the claim | history of the process activities | the steps on the screen and the current one |
| open tasks and their inputs | the claim's tasks; for "Upload photos (customer)": `views`, `customerMessage`; for "Decide claim": `recommendation`, `proposal` | what is waiting for a person right now |
| new claims | the simulated claims system, `GET /api/claims-system/claims`, list only, no files | control center |

Claim variables: `claimNumber`, `description`, `caseData` (JSON: `policyHolder`, `vehicle`, `contractLicensePlate`, `damageDate`, `damageLocation`, `receivedAt`), `claimReport` (PDF), `photo1` … `photo8`, `photoFinding`, `licensePlate`, `missingViews`, `photosReal`, `forensicsFinding`, `damageBoxes`, `views`, `customerMessage`, `receivedPhoto`, `recommendation`, `proposal`, `decision`, `justification`, `agentOutput`, `customerLetter`, `customerLetterByAi`. The screens never request "all variables"; files are loaded only when they are shown.

## What they write

| Screen | Action | How |
|---|---|---|
| control center | accept a claim from the claims system | start `claim-intake` with `claimNumber` |
| control center | cancel or delete a claim (for demos) | delete the instance or its history; administrator only |
| customer | send a photo | complete "Upload photos (customer)" with the file `newPhoto` |
| customer | report a claim herself | start `claim-report` with `policyNumber`, `damageDate`, `damageLocation`, `description`, `photo1` … `photo8`; the process drops everything else and sets the claim number and the business key itself |
| customer | read the letter and close the claim | complete "My claim"; the engine does not allow this while the claim is running |
| claims handler | decide | complete "Decide claim" with `decision` (`settle` or `review`) and `justification` |

## What the screens do not do

- They do not set the recommendation and do not touch the agent's decision: only the agent gives the recommendation, only the claims handler makes the decision, and the models erase anything that did not come from there.
- They do not store the password: on the page of the embedded variant it lives only in memory, and a reload asks again (the sign-in form says so); the webclient forms never see the password and use the webclient token.
- They do not open files as pages: the claim report only as a PDF, photos only as images.
- From the model log they take the tools and the state of the run; of the model's messages they show only one in full, the last one the agent received, and only on request.
