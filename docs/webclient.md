# CIB seven Run: the example in the standard webclient

The same process on a standalone CIB seven Run 3.0.0, with nothing built around it: people work in the standard
CIB seven webclient. Each role signs in as its own user and sees only the tasks of its role; the tasks open with
embedded forms that show the claim, the AI's findings and the agent's path.

## Quick start

You need:

- Java 17 or later and Maven;
- `bash`, `curl` and `python3` (macOS or Linux; on Windows, in WSL);
- a language model as for the [embedded engine](embedded-engine.md#quick-start), with the same three values;
- **CIB seven Run 3.0.0**: the engine with its REST API and the webclient in one download
  ([download](https://cibseven.org/en/download/); unpack it into an empty folder, the ZIP has no folder of its own).

**What runs where:** Run on port 8080 (engine, REST API, webclient), the example's simulations of the claims system and
image forensics on port 8412, the model at your provider. Use two terminals.

1. **Terminal 1, in this repository: the simulations.** They keep running in this terminal.

   ```bash
   mvn -DskipTests package
   SPRING_PROFILES_ACTIVE=simulations SERVER_PORT=8412 java -jar target/cibseven-agentic-claims-example.jar
   ```

2. **Terminal 2: start the engine (CIB seven Run).** Go to the folder where you unpacked Run. In this terminal, load
   the example's settings for Run, set your language model and start Run; Run reads all of it when it starts. Write the
   folders as full paths, without `~`: inside the quotes it is not expanded.

   ```bash
   cd '<folder where you unpacked Run>'
   source '<folder of this repository>/webclient/run.env'
   export OPENAI_BASE_URL='<your base URL>'
   export OPENAI_API_KEY='<your API key>'
   export CIBSEVEN_CONNECT_AI_AGENT_DEFAULT_MODEL='<your model>'
   ./start.sh
   ```

   [webclient/run.env](../webclient/run.env) sets Run up for the example: it listens only on this machine, asks for a
   password and checks permissions, and knows where the simulations run (all settings in [Run settings](#run-settings)).
   `./start.sh` starts Run in the background (its log goes on in this terminal) and opens the browser at Run's welcome
   page. Run is ready when `curl -s http://127.0.0.1:8080/engine-rest/engine` answers `[{"name":"default"}]`.

3. **Terminal 2: install the example on Run.**

   ```bash
   cd '<folder of this repository>'
   webclient/setup.sh http://127.0.0.1:8080/engine-rest http://127.0.0.1:8412/api/claims-system
   ```

   It ends with `ready: sign in to the webclient as demo …`. Open <http://127.0.0.1:8080/webapp/> and sign in as one
   of the users below.

To stop: in terminal 2, `cd '<folder where you unpacked Run>'` and `./shutdown.sh`; in terminal 1, Ctrl-C.

> **For your own machine only.** The user `demo` with the password `demo` is a Run administrator, and an administrator
> can deploy a model with a Groovy script, that is, run code on the server. That is why Run here listens only on
> 127.0.0.1 (`SERVER_ADDRESS`). Unlike the application, Run does not check this: without this variable it is
> reachable from the network.

## Who signs in

Open the webclient of your Run, <http://127.0.0.1:8080/webapp/>, and sign in as one of these users. To switch users,
choose **Logout** in the menu under your initials at the top right, or use a private browser window per user.

| Sign in as | Password | Role | What they see |
|---|---|---|---|
| `demo` | `demo` | administrator | the task **AI claims control center**: new claims, all claims, the agent's path; all tasks and the administration |
| `customer` | `demo` | the customer | the filter **My claims**: **Upload photos (customer)** and **My claim**; **Start process** offers the claim report |
| `handler` | `demo` | the claims handler | the filter **Claims to decide**: the **Decide claim** tasks, each named after its claim |

The customer's and the claims handler's tasks open greyed out until you take them: click **Assign to me** at the top of
the task.

## Walk through a claim

### 1. Take the claim over: `demo`

Sign in as `demo` and open the task **AI claims control center**. Under "New in the claims system", click **Take over**
at S-2026-0042. The agent starts at once and asks the customer for the missing photos; its part of a claim takes from
about ten seconds to a minute, depending on the model.

<img src="images/webclient-1-control-center.jpg" alt="The task AI claims control center in the webclient" width="820">

### 2. Send a photo: `customer`

Sign in as `customer`. In the filter **My claims**, open **Upload photos (customer)**, pick a sample photo and send it.

<img src="images/webclient-2-upload-photos.jpg" alt="The customer's task Upload photos with her phone" width="820">

### 3. Decide: `handler`

Sign in as `handler`. In the filter **Claims to decide**, the task is named after its claim: **Decide claim:
S-2026-0042 · Erika Musterfrau · VW ID.4, white**. The AI recommends, you decide.

<img src="images/webclient-3-decide-claim.jpg" alt="The claims handler's task Decide claim" width="820">

Further down are the findings: what the AI saw on each photo, with its boxes on the damage. The red frame is the finding
of image forensics.

<img src="images/webclient-3-findings.jpg" alt="The findings in the webclient: the AI's boxes on the customer's photos" width="820">

Then the agent's path. **Choices** shows every model call against the tools the agent was offered; the bar at the
bottom keeps your decision at hand.

<img src="images/webclient-4-agent-choices.jpg" alt="The agent's path as a table of choices" width="820">

Meanwhile `demo` sees the same claim in **Cockpit** (top menu) → **Processes** → **Claim handling with AI agent** →
the instance with the claim's business key (it stands in the head of the claim): the model with where the claim stands
and how often each of the agent's tools ran, and below the variables the agent keeps, such as its state
(`adHocAgentState`) and the result of each tool (`adHocAgentResults~…`).

<img src="images/webclient-3-cockpit.jpg" alt="The claim in Cockpit: the model of the finished claim with how often each tool ran, the agent's variables below" width="820">

### 4. Read the letter: `customer`

The AI writes the letter and a fixed rule checks it. The customer reads it in her task **My claim** and closes it.

<img src="images/webclient-5-my-claim-letter.jpg" alt="The customer's task My claim with the letter" width="820">

The customer can also report a claim herself: **Start process** → **Claim report by the customer**.

### The second claim: renderings instead of photos

Take over **S-2026-0043** as `demo`. Its three pictures are 3D renderings, not photographs. The agent's photo check
notices it, the agent asks the customer for nothing and hands the claim over to `handler` at once, recommending a
review. Click a screenshot to see it full size.

<table>
<tr>
<td width="33%"><a href="images/webclient-second-1-control-center.jpg"><img src="images/webclient-second-1-control-center.jpg" alt="demo: the claim taken over" width="260"></a><br><sub><code>demo</code>: the claim taken over</sub></td>
<td width="33%"><a href="images/webclient-second-2-decide-claim.jpg"><img src="images/webclient-second-2-decide-claim.jpg" alt="handler: Decide claim" width="260"></a><br><sub><code>handler</code>: Decide claim</sub></td>
<td width="33%"><a href="images/webclient-second-3-findings.jpg"><img src="images/webclient-second-3-findings.jpg" alt="The findings with the AI's boxes" width="260"></a><br><sub>The findings with the AI's boxes</sub></td>
</tr>
<tr>
<td width="33%"><a href="images/webclient-second-4-agent-steps.jpg"><img src="images/webclient-second-4-agent-steps.jpg" alt="The agent's path, step by step" width="260"></a><br><sub>The agent's path, step by step</sub></td>
<td width="33%"><a href="images/webclient-second-5-agent-choices.jpg"><img src="images/webclient-second-5-agent-choices.jpg" alt="The agent's path as choices" width="260"></a><br><sub>The agent's path as choices</sub></td>
<td width="33%"><a href="images/webclient-second-6-my-claim-letter.jpg"><img src="images/webclient-second-6-my-claim-letter.jpg" alt="customer: the letter in My claim" width="260"></a><br><sub><code>customer</code>: the letter in My claim</sub></td>
</tr>
<tr>
<td width="33%"><a href="images/webclient-second-7-control-center-done.jpg"><img src="images/webclient-second-7-control-center-done.jpg" alt="demo: the claim done" width="260"></a><br><sub><code>demo</code>: the claim done</sub></td>
</tr>
</table>

## Good to know

**What `setup.sh` does.** In a single deployment, the script installs the models, the decision table, the control
center, five forms and sample photos from the customer's phone; it creates two users with their groups, permissions and
task filters and starts the administrator's control center. Running it again brings the groups, permissions and filters
back to this state; an existing user keeps its password. The forms are built by `mvn package`. The script signs in to
the REST API as `ENGINE_USER` / `ENGINE_PASSWORD` (by default `demo` / `demo`); no password goes on any command line.
The control center is the task of the user `demo`, even if `ENGINE_USER` is another administrator.

The passwords are `CUSTOMER_PASSWORD` and `HANDLER_PASSWORD`, `demo` by default: this is an example for your own
machine, not for a network.

**The simulations.** The control center in the webclient reads the list of new claims straight from the browser. The
simulation allows this only for the addresses where the webclient is open: by default `http://localhost:8080` and
`http://127.0.0.1:8080`; for another address, use `EXAMPLE_SIMULATION_CLAIMSLISTORIGINS`. The list only, no files.

Only the task's candidate group sees and completes it: "Decide claim" belongs to `handlers`, the customer's tasks
to `customers`. So the customer cannot decide her own claim, and the claims handler cannot answer for her. No separate
task permissions are needed: the engine gives them to the candidate group itself. The users also get access to the task
list, their own profile and reading claims, and the customer gets starting a claim report.

**A simplification in the example:** the user `customer` stands behind the application of all customers and reads all
claims, not only her own. A real portal would show a customer only her own claims, using permissions on each process
instance (the engine's historic instance permissions). And: over REST, the customer can complete her task "Upload
photos (customer)" with other variables than the photo and so change what the claims handler sees; the webclient form
sends only the photo. She cannot set a decision this way: the process erases it. A real portal does not give customers
the engine's REST API: it goes to the engine through its own server and shows a customer only her own claims.

The customer's claim report takes only the form's fields: the policy number, the date, the place, the description and up
to eight photos (JPEG or PNG, up to 10 MB each). The process sets the claim number and the business key; everything
else that comes in at start is dropped, and a wrong value under these names means the report is not accepted.

## The models in the Modeler

The webclient of Run 3.0.0 contains the CIB seven Modeler. Run's `configuration/default.yml` switches it on
(`cibseven.webclient.modeler.enabled: true`) and gives it the element templates of the AI agent connector
(`classpath*:element-templates/*.json`), so no desktop modeler and no template copy are needed: sign in as `demo`, open
the Modeler and load a model from [`diagrams/`](../diagrams/) to see the claim agent with its tools and settings. More
in [Modeler](https://docs.cibseven.org/manual/latest/webapps/modeler/) in the CIB seven documentation.

## Run settings

[webclient/run.env](../webclient/run.env) sets these environment variables; each can be set before sourcing the file
to override it. The language model is set separately, so the key never lands in a file.

| Variable | Value | Why |
|---|---|---|
| `SERVER_ADDRESS` | `127.0.0.1` | Run is reachable only from this machine |
| `CAMUNDA_BPM_RUN_AUTH_AUTHENTICATION` | `composite` | the REST API requires a password or a webclient token; by default Run does not ask for one |
| `CAMUNDA_BPM_AUTHORIZATION_ENABLED` | `true` | the engine checks what each user is allowed to do; off by default in Run |
| `CAMUNDA_BPM_RUN_CORS_ENABLED` | `false` | other pages in the browser cannot call the REST API |
| `CAMUNDA_BPM_DEFAULTSERIALIZATIONFORMAT` | `application/json` | the AI agent's log is read over REST |
| `CAMUNDA_BPM_RUN_EXAMPLE_ENABLED` | `false` | without the example that ships with Run |
| `EXAMPLE_CLAIMS_SYSTEM_URL` | `http://127.0.0.1:8412/api/claims-system` | where the models go to get the claim |
| `EXAMPLE_FORENSICS_URL` | `http://127.0.0.1:8412/api/forensics` | where the models send photos for image forensics |
| `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `CIBSEVEN_CONNECT_AI_AGENT_DEFAULT_MODEL` | address, key and model (set by you, not in the file) | the language model; the key lives only in Run's environment, not in the models or in any file |
| `SERVER_PORT` | not set (Run uses 8080) | only to run Run on another port: then also set `CIBSEVEN_WEBCLIENT_ENGINEREST_URL` to that port and start the simulations with `EXAMPLE_SIMULATION_CLAIMSLISTORIGINS=http://127.0.0.1:<port>` |
| `CIBSEVEN_WEBCLIENT_ENGINEREST_URL` | `http://127.0.0.1:<port>` | only if Run does not listen on port 8080 |

This is the development mode of Run. For a real installation, Run is started with `./start.sh --production`
(`configuration/production.yml`): type checks when reading variables, a password policy, no `demo` user; the AI
connector is switched on there with the flag `--ai`. The example is not set up for this mode.

## If something goes wrong

| What you see | What to do |
|---|---|
| "An unexpected technical error" right after signing in as another user in the same browser | The webclient opened the last filter of the previous user, and this user may not read it; pick your own filter, then the error does not come again |
| Sign-in fails although the password is right | After a wrong password the engine refuses even the right one for a few seconds; wait and sign in again |
| "Claims system unreachable" in the control center | The simulations are not running at the address given to `setup.sh`, or the webclient's address is not in `EXAMPLE_SIMULATION_CLAIMSLISTORIGINS` |
