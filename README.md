# CIB seven: agentic claims example

An AI agent and a person handle a car insurance claim together, in one BPMN process of
[CIB seven](https://cibseven.org) 3.0.0. The agent works inside an **agentic ad hoc sub-process**: it decides which
step comes next. A person always makes the decision.

> [!NOTE]
> **Beta:** the agentic ad hoc sub-process is a beta feature in CIB seven 3.0.0 and not yet intended for production
> use. More in the [documentation](https://docs.cibseven.org/manual/latest/user-guide/process-engine/agentic-ad-hoc-subprocess/).

The example runs the same process in two ways:

| | **Embedded engine** | **CIB seven webclient** |
|---|---|---|
| What runs | one Spring Boot application with the engine inside | CIB seven Run 3.0.0 with the standard webclient |
| Where people work | the application's own pages for the three roles | the standard Tasklist, each role with its own user |
| Good for | seeing the agent at work in a few minutes | seeing it in the product your users already know |
| Start here | [docs/embedded-engine.md](docs/embedded-engine.md) | [docs/webclient.md](docs/webclient.md) |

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

A key typed like this stays in your shell's history; the guide shows how to type it
[hidden](docs/embedded-engine.md#configure-the-language-model).

Then open <http://127.0.0.1:8070>, sign in as `demo` / `demo` and click **Take over** at claim S-2026-0042. The agent
gets to work right away.

- Step by step and with all settings: [Embedded engine](docs/embedded-engine.md)
- The same claim in the standard CIB seven webclient: [CIB seven webclient](docs/webclient.md)

## The process

![The process "Claim handling with AI agent": the claim agent with its tools, the claims handler's decision, the letter](docs/images/process-claim-handling.png)

A driver hits a bollard while pulling out of a charging station and reports the damage with a single close-up. The
**claim agent** sees that an overview and the license plate are missing and asks her for another photo. The new photo
arrives — but its plate does not match the policy, and the image forensics finds traces of editing. The agent hands
the claim to the **claims handler** with a clear recommendation: look closer. The handler decides. Only then does the
AI write the letter, and a fixed rule checks it before it goes out.

A second claim is ready too: its pictures look convincing, but they are 3D renderings, not photographs — and the
agent notices.

## What it looks like

<table>
<tr>
<td width="50%"><a href="docs/images/app-claim-done.jpg"><img src="docs/images/app-claim-done.jpg" alt="The control center of the embedded engine: a claim from takeover to the letter, with the agent's steps beside it"></a><br><sub><b>Embedded engine</b> · a claim from takeover to the letter</sub></td>
<td width="50%"><a href="docs/images/webclient-second-3-findings.jpg"><img src="docs/images/webclient-second-3-findings.jpg" alt="Findings in the CIB seven webclient: the AI's boxes on three 3D renderings, not a real photo"></a><br><sub><b>Webclient</b> · the AI's findings on 3D renderings</sub></td>
</tr>
</table>

More screenshots, step by step, on [docs/embedded-engine.md](docs/embedded-engine.md) and
[docs/webclient.md](docs/webclient.md).

## What the example shows

- **An agentic ad hoc sub-process.** The activities inside are the agent's tools. In every turn the language model
  picks the next one from the claim and the results so far; the order is not drawn in the model.
- **A human in the loop.** The customer (missing photos) and the claims handler (the decision) are ordinary user
  tasks. The agent recommends, but never decides.
- **Guardrails in the model, not in code.** Which tools exist, how many turns the agent gets, what waits while
  something else runs, what happens when the customer does not answer and which letters may go out: all of it is set
  in the BPMN model, where a process developer can see and change it.
- **Every step is traceable.** The agent's path shows each model call: what the agent saw, what it could do and what
  it chose.
- **Embedded or in the standard webclient.** The same models run in your own Spring Boot application or on CIB seven
  Run, where people work in the Tasklist they know.

## Learn more

- **[In a Spring Boot application](docs/embedded-engine.md)** — start, a claim step by step; configuration, security
  and tests
- **[On CIB seven Run, in the webclient](docs/webclient.md)** — setup on Run, users, a claim step by step
- **[The process models](docs/process.md)** — the models, how the agent works, its guardrails, what you can change in
  the Modeler
- **[Pages, forms and the engine](docs/frontend.md)** — what the application's pages and the webclient forms read from
  the engine and write to it
- **How it works** — the whole picture on one page, served by the running application at `/overview.html` (source in
  [docs/how-it-works/](docs/how-it-works/))
- **CIB seven documentation** — the
  [ad hoc sub-process](https://docs.cibseven.org/manual/latest/reference/bpmn20/subprocesses/ad-hoc-subprocess/) and the
  [AI agent connector](https://docs.cibseven.org/manual/latest/reference/connect/ai-agent-connector/)

## What is real and what is simulated

| Part | Real or simulated |
|---|---|
| CIB seven engine, REST API, agentic ad hoc sub-process, AI agent connector, HTTP connector | Real, CIB seven 3.0.0 |
| Language model | Real: every AI step calls the model you configure, with the photos and the claim's data |
| Claims system and image forensics | Simulated inside the application, with two invented claims |
| Customer channel | Simulated: the customer page or her tasks in the webclient stand in for her app |
| Letter to the customer | Written and checked, but not sent |
| People, policies, license plates | Invented; the photo of S-2026-0042 is an edited photo under CC BY 2.0 (see [NOTICE](NOTICE)) |

## Build and tests

`mvn verify` builds everything and runs both claims through the models against a fake language model, so the tests
need no key. The example itself runs only with a real model.

## License

Apache License 2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE).
