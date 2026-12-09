# Embedded engine: the example in one Spring Boot application

The engine runs inside one Spring Boot application, together with the application's own pages for the three roles.
One person signs in and switches between the roles at the top: **Control center**, **Claims handler** and
**Customer**. It is the quickest way to watch the agentic ad hoc sub-process at work.

## Quick start

You need Java 17 or later, Maven and a language model that you reach through an OpenAI-compatible API and that supports tool
calling and image input. Put in your own three values, replacing each `<…>` with its brackets: `<your base URL>` is
the address of that API (it usually ends in `/v1`), `<your API key>` your key for it and `<your model>` the model's
name as your provider writes it. For example, the two we ran it with:

| Provider | `<your base URL>` | `<your model>` |
|---|---|---|
| Anthropic | `https://api.anthropic.com/v1` | `claude-sonnet-5-5` |
| OpenRouter | `https://openrouter.ai/api/v1` | `anthropic/claude-sonnet-5.5` |

macOS and Linux:

```bash
mvn -DskipTests package
export OPENAI_BASE_URL='<your base URL>'
export OPENAI_API_KEY='<your API key>'
export CIBSEVEN_CONNECT_AI_AGENT_DEFAULT_MODEL='<your model>'
java -jar target/cibseven-agentic-claims-example.jar
```

Windows (PowerShell):

```powershell
mvn -DskipTests package
$env:OPENAI_BASE_URL = '<your base URL>'
$env:OPENAI_API_KEY = '<your API key>'
$env:CIBSEVEN_CONNECT_AI_AGENT_DEFAULT_MODEL = '<your model>'
java -jar target\cibseven-agentic-claims-example.jar
```

A key typed like this stays in your shell's history; to type it hidden, see
[Configure the language model](#configure-the-language-model).

Then open <http://127.0.0.1:8070> and sign in as `demo` with the password `demo`.

## Walk through a claim

### 1. Take the claim over: Control center

Under "New in the claims system", click **Take over** at S-2026-0042. The agent starts at once: it checks the photos,
sees that an overview and the license plate are missing, and asks the customer for them. The agent's part of a claim
takes from about ten seconds to a minute, depending on the model.

<img src="images/app-1-control-center.jpg" alt="The control center: new claims, the running claim and the AI's findings" width="820">

### 2. Send a photo: Customer

Under **My claims**, her newest claim S-2026-0042 is already open: the customer sees the agent's request on her phone.
Pick one of the sample photos (**Edited** is the interesting one) and send it.

<img src="images/app-2-customer.jpg" alt="The customer page with the agent's request on her phone" width="820">

### 3. Decide: Claims handler

The agent checks the new photo and hands the claim over with a recommendation. You decide: settle or review further.
The decision shows the views, the plate read on the photo against the policy and the image forensics at a glance. On
the right, the AI agent panel lists the agent's steps; a click opens the step in the agent's path further down.

<img src="images/app-3-claims-handler.jpg" alt="The claims handler page with the AI's recommendation and the decision" width="820">

Further down are the findings: what the AI saw on each photo, with its boxes on the damage, green where it is sure and
amber where it is not. The red frame is the finding of image forensics.

<img src="images/app-3-findings.jpg" alt="The findings: the AI's boxes on the customer's photos and the red frame of image forensics" width="820">

The agent's path, step by step: click a step to see what the agent received, what it chose and what else it could have
done. **Choices** shows every model call against the tools the agent was offered, with the result of each.

<img src="images/app-3-agent-steps.jpg" alt="The agent's path, step by step, with the details of one step" width="820">

### 4. Read the letter: Customer

The AI writes the letter, a fixed rule checks it, and the customer reads it on her phone and closes her claim.

<img src="images/app-4-customer-letter.jpg" alt="The customer page with the letter on her phone" width="820">

### The second claim: renderings instead of photos

Take over **S-2026-0043**. Its three pictures are 3D renderings, not photographs. The agent's photo check notices it,
the agent asks the customer for nothing and hands the claim over at once, recommending a review. Click a screenshot to see
it full size.

<table>
<tr>
<td width="33%"><a href="images/app-second-1-control-center.jpg"><img src="images/app-second-1-control-center.jpg" alt="Control center: the claim taken over" width="260"></a><br><sub>Control center: the claim taken over</sub></td>
<td width="33%"><a href="images/app-second-2-claims-handler.jpg"><img src="images/app-second-2-claims-handler.jpg" alt="Claims handler: not a real photo, a review recommended" width="260"></a><br><sub>Claims handler: not a real photo, a review recommended</sub></td>
<td width="33%"><a href="images/app-second-3-findings.jpg"><img src="images/app-second-3-findings.jpg" alt="The findings with the AI's boxes" width="260"></a><br><sub>The findings with the AI's boxes</sub></td>
</tr>
<tr>
<td width="33%"><a href="images/app-second-4-agent-steps.jpg"><img src="images/app-second-4-agent-steps.jpg" alt="The agent's path: check, hand over" width="260"></a><br><sub>The agent's path: check, hand over</sub></td>
<td width="33%"><a href="images/app-second-5-customer-letter.jpg"><img src="images/app-second-5-customer-letter.jpg" alt="Customer: the letter on the phone" width="260"></a><br><sub>Customer: the letter on the phone</sub></td>
</tr>
</table>

### Between two demos

- **Run the demo again** at a claim in "New in the claims system" takes the same claim over once more.
- **Delete claim (reset the demo)** in the head of a finished claim deletes it with its history, after a confirmation.
- **Remove completed claims** under the list deletes all finished claims with their history.
- **Cancel claim** in the head of a running claim ends it and deletes it, e.g. to start over or to clear a claim that
  is stuck with an incident.

These are demo tools: they delete for good and need the administrator's rights. The two that remove claims never remove
a running one.

## Reference for Java developers

The application, its configuration, security and tests. The models are described in [process.md](process.md), what
the screens read and write in [frontend.md](frontend.md), the same example on CIB seven Run in
[webclient.md](webclient.md).

### What it serves

| Path | What |
|---|---|
| `/` | The role pages: control center, claims handler, customer (plain HTML, CSS and JS, built by Maven into the jar) |
| `/overview.html` | How it works: the explanation page, source in [how-it-works/](how-it-works/) |
| `/engine-rest` | CIB seven REST API, HTTP Basic authentication |
| `/api/claims-system` | Simulated claims system |
| `/api/forensics` | Simulated image forensics service |

The engine stores its data in an H2 database in the folder `data/` below the working directory. The application
contains none of the CIB seven web applications (Cockpit, Tasklist, Admin): the role pages talk to the REST API,
and everything they do not offer, such as retrying a failed step, is done over the REST API
(`/engine-rest`).

### Build and run in detail

#### Prerequisites

- JDK 17 or later and Maven 3.9.
- For the build, access to Maven Central, nodejs.org (Node.js for the UI build) and registry.npmjs.org. The parent POM of CIB seven also names the public CIB seven repository
  artifacts.cibseven.org, so Maven asks it for a few POMs as well; everything the build needs is on Maven Central.
- For running claims, access to a language model through an OpenAI-compatible API. The agent calls tools and looks at
  the photos, so the model must support tool calling and image input. The example
  runs only with such a model: without a key and a model name the application does not start.
- A user of the group `camunda-admin`, as the demo user `demo` is: it sees and completes every task, so one user
  plays all three roles here; see [Security notes](#security-notes). On CIB seven Run every role has a user of its
  own with fewer rights ([webclient.md](webclient.md)).

#### Build

```bash
mvn verify
```

This builds the UI, runs all tests (no language model or key needed, see [Tests](#tests)) and writes
`target/cibseven-agentic-claims-example.jar`. `mvn package -DskipTests` is faster.

#### Configure the language model

The AI agent connector of CIB seven reads three environment variables of the application's process. The application
refuses to start without the key and the model:

| Variable | Meaning | Example |
|---|---|---|
| `OPENAI_BASE_URL` | Base URL of the OpenAI-compatible API | `https://api.anthropic.com/v1` |
| `OPENAI_API_KEY` | API key; the connector sends it only to `OPENAI_BASE_URL` | |
| `CIBSEVEN_CONNECT_AI_AGENT_DEFAULT_MODEL` | Model for every AI step | `claude-sonnet-5-5` |

Set them only for the application, not in a file of this repository.

Windows (PowerShell 7):

```powershell
$env:OPENAI_BASE_URL = '<your base URL>'
$env:OPENAI_API_KEY = Read-Host -MaskInput 'API key'
$env:CIBSEVEN_CONNECT_AI_AGENT_DEFAULT_MODEL = '<your model>'
java -jar target\cibseven-agentic-claims-example.jar
```

Windows (Command Prompt): `set OPENAI_BASE_URL=...` and so on, then the same `java -jar` command.

macOS and Linux (bash and zsh; `read -p` would mean something else in zsh, hence `printf`):

```bash
export OPENAI_BASE_URL='<your base URL>'
printf 'API key: '; read -rs OPENAI_API_KEY; echo; export OPENAI_API_KEY
export CIBSEVEN_CONNECT_AI_AGENT_DEFAULT_MODEL='<your model>'
java -jar target/cibseven-agentic-claims-example.jar
```

#### Open the role pages

Open <http://127.0.0.1:8070> and sign in as `demo` with the password `demo` (see
[Changing the demo credentials](#changing-the-demo-credentials)). The three pages at the top are the roles:
**Control center** (all claims, take one over, the agent's path), **Claims handler** (the claims to decide) and
**Customer** (her claims on the phone, a new report). The password stays on the page only: a reload asks for it again.

### Configuration reference

Every Spring Boot property can be set as an environment variable (relaxed binding, e.g. `SERVER_PORT`) or as a
command line argument (`--server.port=8080`).

| Setting | Default | Meaning |
|---|---|---|
| `EXAMPLE_USER`, `EXAMPLE_PASSWORD` | `demo`, `demo` | Administrator, created when the data folder is new. On an existing data folder they do not change the existing user; see [Changing the demo credentials](#changing-the-demo-credentials). |
| `SERVER_ADDRESS` | `127.0.0.1` | Network address the application listens on. Only this machine can reach it. On any other address the application refuses to start while a user can sign in with the password `demo`; a proxy, tunnel or port forwarding in front of it goes unnoticed (see [Security notes](#security-notes)). |
| `SERVER_PORT` | `8070` | HTTP port |
| `example.claims-system-url` (`EXAMPLE_CLAIMS_SYSTEM_URL`) | the simulation in the application¹ | Base URL of the claims system; the intake reads `<url>/claims/<claim number>` |
| `example.forensics-url` (`EXAMPLE_FORENSICS_URL`) | the simulation in the application¹ | URL the photo check posts the photos to |
| `example.simulation.forensics-outage-marker` | `data/forensics-outage` | While this file exists, the forensics simulation answers 503, to show an outage; the claim continues without a forensic finding |
| `example.simulation.claims-list-origins` (`EXAMPLE_SIMULATION_CLAIMSLISTORIGINS`) | empty; `http://localhost:8080,http://127.0.0.1:8080` in the profile `simulations` | Addresses of a webclient whose control center may read the list of new claims from the browser (CORS, the list only, no files) |
| `SPRING_PROFILES_ACTIVE=simulations` | | Only the simulated claims system and image forensics, without engine and REST API: for CIB seven Run ([webclient.md](webclient.md)) |
| `spring.datasource.url` | `jdbc:h2:file:./data/process-engine` | Engine database |
| `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `CIBSEVEN_CONNECT_AI_AGENT_DEFAULT_MODEL` | | Language model, see [Configure the language model](#configure-the-language-model) |

¹ At `http://127.0.0.1:<SERVER_PORT>`, or at `SERVER_ADDRESS` if that is a specific address and not 0.0.0.0 or
`::`, so the application reaches itself wherever it listens.

**Data folder.** `data/` below the working directory holds the database, so claims survive a restart. Stop the
application and delete the folder to start from scratch. Only one application may use a data folder at a time.

See [`src/main/resources/application.yaml`](../src/main/resources/application.yaml) for all settings.

### Security notes

The example is meant to run on your own machine. Read this section before you expose it.

- **REST API.** `/engine-rest` requires HTTP Basic authentication against the engine's users, and the engine checks
  authorizations. Over plain HTTP the password is not encrypted; put a TLS proxy in front before you leave loopback.
- **Loopback by default.** The application listens on 127.0.0.1. With `SERVER_ADDRESS=0.0.0.0` (or any address other
  than a loopback address) it is reachable from the network. It then refuses to start as long as any user can sign in
  with the password `demo`, and says which user; change the credentials first, see below. The check only knows the
  address the application listens on: if you expose it in another way, through a reverse proxy, a tunnel or port
  forwarding to 127.0.0.1, it notices nothing. Replace the demo credentials before you do that.
- **Administrators can run code.** Every administrator, the demo user included, can deploy process models over the
  REST API, and the Groovy scripts in a model run inside the application with its rights. Treat an administrator's
  password like a login to the machine.
- **Simulations without authentication.** `/api/claims-system` and `/api/forensics` answer anyone who can reach the
  application. They serve and accept invented data only.
- **The demo user is an administrator.** Only this is supported in the application. The user tasks name candidate
  groups (`handlers`, `customers`), which CIB seven Run uses; a user with fewer rights in the application would need
  authorizations for everything the desk does over REST (start the intake, read the history including variables and
  file contents, claim and complete tasks, cancel claims, delete claims and their history), and possibly more for the
  steps of the agent; this has not been worked out or tested for the application. On CIB seven Run the example
  works with such users; [webclient.md](webclient.md) lists their rights.
- **Headers.** Every response carries a Content Security Policy (scripts, styles and connections only from the
  application itself, images also as blob URLs, no plugins, no form submissions, no embedding in frames),
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer`.
- **Failed sign-ins lock the user.** The engine's defaults apply: after a failed sign-in it refuses the next one for
  a while, even with the right password (3 s, doubling with every further failure, at most 60 s); after 10 failed
  attempts in a row the user stays locked until an administrator unlocks it. Failed attempts over the REST API count
  as well, also at `POST /engine-rest/identity/verify`, which answers without authentication: anyone who can reach
  the application can lock a user, on loopback only someone on this machine. The example keeps these defaults on
  purpose: once the application is reachable from the network, the lock is what stops the guessing of passwords, and
  a lock-out is easy to undo (see [Troubleshooting](#troubleshooting)). With a second administrator you can undo it
  without losing data: start the application once with another `EXAMPLE_USER` and `EXAMPLE_PASSWORD`, which adds
  one.
- **Credentials in the browser.** The role pages keep the password in memory only; a reload asks again. The REST API
  answers a missing or wrong password with `WWW-Authenticate: Basic`, so a browser that opens `/engine-rest` directly
  shows its own sign-in dialog. Do not sign in there: the browser keeps such credentials and sends them with later
  requests to this address, also with forms of other pages.
- **Variables by allowlist.** The role pages ask for the variables of a claim by name and never load all variables
  of a claim.
- **No key in claims.** Key, endpoint and model come from the environment of the application, not from the claim. The
  API key is not stored in a claim. The model name and the endpoint URL are, on purpose: the AI connector records
  them in its call log (variables `cibseven-connect-ai-agent_<activity>~N`) for every model call, so that it can be
  traced later which model answered where.
- **Data sent to the model.** Every AI step sends its input to the configured provider: the photos, the vehicle on the
  policy and the customer's description for the photo check, claim data and decision for the letter. All data in the example is
  invented.
- **Prompt injection.** The customer's description goes into the prompts. For the letter the fixed rule limits the
  effect; the agent's request to the customer passes no such rule.

#### Changing the demo credentials

`EXAMPLE_USER` and `EXAMPLE_PASSWORD` only take effect when the data folder is new: the engine creates that user as
administrator at the first start and never changes an existing user.

- **New data folder:** stop the application, delete `data/` (this deletes all claims) and start it with both variables
  set.
- **Keep the data folder:** start the application on 127.0.0.1 with a new `EXAMPLE_USER` and `EXAMPLE_PASSWORD`.
  This adds a second administrator; `demo` stays one, with its password. Delete it as the new user (curl asks for
  the password), then restart with the address you want:

  ```bash
  curl -u <new user> -X DELETE http://127.0.0.1:8070/engine-rest/user/demo
  ```

### Tests

`mvn verify` needs no language model and no key:

| Tests | What they cover |
|---|---|
| `ClaimHandlingIntegrationTest` | Both claims end to end in the application, with job executor and simulations, against a fake OpenAI-compatible endpoint inside the test ([`FakeChatModel`](../src/test/java/org/cibseven/example/claims/FakeChatModel.java)); the guardrails of the agent and the process (unknown tool, turn and call limits, a tool blocked while another runs, only a person decides); who may work on which task; the letter rule with drafts in both directions; an unreachable forensics service; a process variable named like the configuration bean |
| `CustomerReportTest` | The customer's report: the decision table reads the policy, the claim runs like one from the claims system, an unknown policy ends without a claim; only the form's fields are kept, wrong values are refused, claim number and business key come from the process |
| `MyClaimIntegrationTest` | "My claim" starts with the claim and closes only after it ended |
| `ComparisonModelTest` | The model without an agent in `docs/how-it-works/comparison/` has the same letter rule |
| `ClaimsExampleApplicationTest` | Deployment, the bean `example` in scripts, REST authentication, the lock after failed sign-ins, security headers, the explanation page |
| `NetworkExposureCheckTest` | The application refuses to start on a reachable address while a user has the password `demo` |
| `LanguageModelCheckTest` | The application refuses to start without a key or a model |
| `ExamplePropertiesTest` | The default endpoints follow the address the application listens on |
| `SimulationEndpointsTest`, `SimulationsOnlyProfileTest` | The simulated claims system and forensics service; the list of new claims for a webclient; the profile without engine |
| `frontend/test/*.test.js` (`npm test` in `frontend/`) | Logic of the screens and the forms as built |

The connector reads its endpoint and key only from the environment, so Maven starts the test JVM with
`OPENAI_BASE_URL` pointing to a free loopback port and a key that is not secret (`pom.xml`, surefire). The fake refuses
to start on any other address, so a test never reaches a real model. To run the integration tests in an IDE, set the
same three variables for the test run, with a free port of your choice (e.g. `OPENAI_BASE_URL=http://127.0.0.1:18071/v1`,
any key, `CIBSEVEN_CONNECT_AI_AGENT_DEFAULT_MODEL=fake-model`). The requests the fake received are written to
`target/fake-model/`.

#### Developing the screens

In `frontend/`, `npm run dev` starts Vite on <http://localhost:5173> and forwards the REST API and the simulations to
the running application (`EXAMPLE_URL`, default `http://127.0.0.1:8070`). Use the Node.js that the Maven build put
into `target/node`, or your own Node.js 22.12 or later.

### Build details

- **Node.js** comes from nodejs.org in the version set in `pom.xml` (`node.version`).
- **npm packages** come from registry.npmjs.org as pinned with integrity hashes in `frontend/package-lock.json`
  (`npm ci`); install scripts are switched off in `frontend/.npmrc`.
- **Smaller jar.** The AI agent connector also brings what its knowledge ingestor and retrieval from a vector store
  need (ONNX runtime, a local embedding model, tokenizers, pgvector with the PostgreSQL driver, PDFBox), about 200 MB.
  The example uses neither, so `pom.xml` excludes them: the jar has about 80 MB instead of about 290 MB. Remove the
  exclusions if you add retrieval.
- **CI.** [`.github/workflows/build.yml`](../.github/workflows/build.yml) runs `mvn verify` with Temurin 17.

### Notes from building the example

Findings that may help when you use the same parts:

- **Spring Boot 4 needs `spring-boot-starter-jdbc` next to the CIB seven starter**, for the connection pool and the
  transaction manager of the engine.
- **The AI agent connector writes its call log with Jackson 2** and declares it as provided, so the application adds
  `com.fasterxml.jackson.core:jackson-databind`.
- **The call log is readable over REST only as JSON.** With `camunda.bpm.default-serialization-format:
  application/json` the connector's chat log (`cibseven-connect-ai-agent_<activity>~N`) is stored as JSON; the
  connector's internal state stays Java-serialized.
- **Endpoint and key only from the environment.** The connector reads `OPENAI_BASE_URL` and `OPENAI_API_KEY` from
  environment variables only (the model also from the system property `cibseven.connect.ai-agent.defaultModel`), so the
  tests set them for the test JVM.
- **Expressions and scripts resolve names differently.** In an expression (`${example.forensicsUrl}`) a process
  variable named `example` hides the Spring bean of that name; in a Groovy script the bean comes first. The models
  therefore read the endpoints in scripts.
- **A "Decide claim" inside the agent is not enough.** The agentic sub-process also ends when the agent answers with
  text only or reaches a limit; whatever must happen afterwards, such as a person's decision, needs a check after it
  in the model (here the gateway "Decided by the claims handler?" and the task after it).
- **Whoever completes a task can set any variable of the claim.** The engine writes the variables of a task
  completion to the claim unless the task declares them itself. A variable that a gateway trusts, such as `decision`,
  therefore has to be removed wherever another task could have set it (here at the start of the claim and at the end
  of "Upload photos").
- The large retrieval dependencies of the connector and the EU AI Act warning in the log: see
  [Build details](#build-details) and [Troubleshooting](#troubleshooting).

### Troubleshooting

| Problem | What to do |
|---|---|
| The application stops at start: "OPENAI_API_KEY is not set" (or the model) | The example runs only with a real language model: set the three variables of [Configure the language model](#configure-the-language-model). |
| Port 8070 is in use | Start with `SERVER_PORT=8071`. |
| Sign-in fails | User and password are those of the first start with this data folder; see [Changing the demo credentials](#changing-the-demo-credentials). After a failed attempt the engine refuses the next one for a few seconds, even with the right password (3 s, doubling up to 60 s): wait and try again. |
| Sign-in fails for good, also after waiting a minute | After 10 failed attempts in a row the engine locks the user until an administrator unlocks it. Another administrator unlocks it with `curl -u <admin> -X POST http://127.0.0.1:8070/engine-rest/user/<locked user>/unlock`. Without another administrator, stop the application and delete `data/`; this deletes all claims. |
| A claim stops right after the takeover with an incident at "Claim agent" | Most often: the language model cannot be reached (in the technical message a `ConnectException`, an unknown host or a timeout), or it rejected the request (wrong key, unknown model). The agent calls the model first, before any photo check. Check `OPENAI_BASE_URL`, `OPENAI_API_KEY` and `CIBSEVEN_CONNECT_AI_AGENT_DEFAULT_MODEL` in the application's environment and that the endpoint is reachable from the machine; the application log has the error. Restart the application with the corrected variables, cancel the claim in the control center and take the claim over again. |
| A claim stops with an incident at "Check views with AI", "Mark damage with AI" or "Write letter to customer" | The model call failed, also after the second attempt 5 s later. Check the three variables of the language model as above, and that the model supports images and tool calling. Cancel the claim in the control center and take the claim over again. |
| A claim stops with an incident at "Check image forensics" | The forensics service cannot be reached at all (connection error, `HTCL-02007 Unable to execute HTTP request`); the step was tried twice, 5 s apart. Check `EXAMPLE_FORENSICS_URL`. Then retry the step over the REST API (`PUT /engine-rest/job/<job id>/retries` with `{"retries": 1}`; the job ID is in the incident), or cancel the claim in the control center. |
| The agent does not ask for photos or recommends oddly | The model decides; answers vary between runs and models. The agent's path in the control center shows what it saw and chose. |
| "Forensics service unreachable" in the findings | The forensics service answered, but not with 200: no incident, the claim continues without a forensic finding. The simulation answers 503 while `data/forensics-outage` exists; delete the file. |
| The log shows `WARN … EU AI Act Art. 12(3): no caller identity resolved` for AI steps | Expected here. The AI connector records for its audit trail who started the claim of each model call; the claims of this example are started by the claims system, without a signed-in user, and the connector says so. |
| The log shows `WARN … ENGINE-09032 Could not find the 'jackson.properties' file on the classpath` at the first REST call | Seen in the application and in Run; it has no effect on the example. |
| Start from scratch | Stop the application and delete `data/`. |

