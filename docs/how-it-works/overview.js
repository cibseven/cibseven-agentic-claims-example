/*
 * How it works: draws the overview diagram with its tooltips, plays the AI agent's rounds for a sample case and
 * switches between the two BPMN models. A separate file because the application serves this page under a Content
 * Security Policy that refuses inline scripts.
 */
(function () {
  const $ = (id) => document.getElementById(id)
  const esc = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

  // Points of an arrowhead with its tip at (x, y), pointing l(eft), r(ight), u(p) or d(own)
  function headPoints(x, y, dir) {
    const corners = {
      l: [[x, y], [x + 12, y - 7], [x + 12, y + 7]],
      r: [[x, y], [x - 12, y - 7], [x - 12, y + 7]],
      u: [[x, y], [x - 7, y + 12], [x + 7, y + 12]],
      d: [[x, y], [x - 7, y - 12], [x + 7, y - 12]]
    }[dir]
    return corners.map((point) => point.join(',')).join(' ')
  }

  /* ---------- Overview diagram: who is involved ---------- */

  // The three zones: role, x, width, title, subtitle
  const ZONES = [
    ['human', 16, 330, 'CUSTOMER', 'on the go, by phone'],
    ['sys', 366, 640, 'INSURER', 'claims staff and systems'],
    ['ai', 1026, 398, 'AI SERVICES', 'connected via connectors']
  ]

  // The boxes around CIB seven; the key also picks the tooltip in INFO
  const NODES = {
    customer: {
      x: 50, y: 300, w: 262, h: 110, role: 'human', icon: 'phone',
      title: 'Customer', lines: ['sends missing photos', 'from the phone']
    },
    desk: {
      x: 496, y: 100, w: 380, h: 120, role: 'human', icon: 'list', hitl: true,
      title: 'Role pages', lines: ['Pages of this example']
    },
    claims: {
      x: 526, y: 540, w: 320, h: 104, role: 'sys', icon: 'db',
      title: 'Claims system', lines: ['claims, policies, photos']
    },
    imageModel: {
      x: 1076, y: 248, w: 298, h: 100, role: 'ai', icon: 'eye',
      title: 'Image model', lines: ['checks views', 'and license plate']
    },
    forensics: {
      x: 1076, y: 390, w: 298, h: 100, role: 'ai', icon: 'scan',
      title: 'Image forensics', lines: ['detects edited', 'photos']
    }
  }

  // Tooltips: title, paragraphs (may contain markup) and what the part is in this example
  const INFO = {
    desk: {
      title: 'Role pages',
      text: [
        'The interface of this example, in the same application as the engine.',
        'Shows new claims, stations, findings and every step of the agent. '
          + 'This is where the claims handler decides (human in the loop).'
      ],
      inExample: 'In this example: real.'
    },
    seven: {
      title: 'CIB seven',
      text: [
        '<b>Process:</b> runs the case according to the BPMN model and calls the claims system, image model '
          + 'and forensics through connectors.',
        '<b>AI agent:</b> a language model picks the next step from the tools the process model allows. '
          + 'CIB seven executes and logs every model call. Only a decision by the claims handler leads to the letter.'
      ],
      inExample: 'In this example: real, CIB seven 3.0.0.'
    },
    claims: {
      title: 'Claims system',
      text: [
        'Holds claims and policies and provides the claim report, case data and photos.',
        'In this example, the control center lists new claims. '
          + 'In production, the claims system can also report them to CIB seven itself.'
      ],
      inExample: 'In this example: simulated, with two sample claims.'
    },
    customer: {
      title: 'Customer',
      text: [
        'Receives the agent’s request and uploads the missing photo.',
        'At the end there is a letter about the outcome, written by the AI and checked by a fixed rule.',
        'In production that is the insurer’s channel. This example shows it as a phone on the Customer page.'
      ],
      inExample: 'In this example: simulated as a phone on the Customer page.'
    },
    imageModel: {
      title: 'Image model',
      text: [
        'AI with image input, connected through the AI connector of CIB seven.',
        'Spots missing views, reads the license plate, compares with the description and draws boxes around '
          + 'the damage on the photos.',
        'Which model answers is set in the environment of the application: '
          + 'a language model endpoint with tool calling and image input.'
      ],
      inExample: 'In this example: real, the model you configure.'
    },
    forensics: {
      title: 'Image forensics',
      text: [
        'Checks photos for later editing, connected through the HTTP connector of CIB seven.',
        'The finding is a hint for the agent and the claims handler, not a reason to reject. '
          + 'CIB has no image forensics of its own; an external solution is connected.'
      ],
      inExample: 'In this example: simulated, recognizes the prepared test image.'
    }
  }

  // Background drawings: the customer photographs the license plate; a photo under the magnifying glass
  const SCENES = `<g class="ill h" aria-hidden="true" transform="translate(20,0)">
  <path class="o" d="M36,279 H288"/>
  <circle cx="84" cy="150" r="26"/>
  <path d="M40,278 C40,222 58,206 86,206 C114,206 132,222 132,278 Z"/>
  <path class="o" d="M124,232 L154,216"/>
  <rect x="198" y="214" width="84" height="56" rx="10"/>
  <path d="M210,214 L218,192 L262,192 L270,214 Z"/>
  <rect x="205" y="224" width="12" height="7" rx="2"/><rect x="263" y="224" width="12" height="7" rx="2"/>
  <rect class="w" x="222" y="238" width="36" height="11" rx="2"/>
  <rect x="204" y="268" width="14" height="10" rx="3"/><rect x="262" y="268" width="14" height="10" rx="3"/>
  <path class="o d" d="M184,206 L221,240 M184,228 L221,248"/>
  <rect x="152" y="184" width="32" height="54" rx="6"/>
  <rect class="w" x="157" y="192" width="22" height="38" rx="2"/>
  <rect x="160" y="208" width="16" height="6" rx="1"/>
</g>
<g class="ill a" aria-hidden="true" transform="translate(126,0)">
  <g transform="rotate(-5 1080 160)">
    <rect x="990" y="104" width="180" height="116" rx="6"/>
    <path class="w" d="M1008,196 L1008,180 Q1010,172 1020,171 L1044,168 L1062,150 Q1066,147 1072,147 L1112,147
      Q1118,147 1122,151 L1138,168 L1150,170 Q1158,172 1158,180 L1158,196 Z"/>
    <circle class="w" cx="1036" cy="198" r="11"/><circle class="w" cx="1130" cy="198" r="11"/>
  </g>
  <circle class="o" cx="1196" cy="176" r="34"/><path class="o" d="M1220,200 L1240,222"/>
</g>`

  // A flow line with its arrowheads [x, y, dir]
  const flow = (x1, y1, x2, y2, role, heads) => `<path class="fl ${role}" d="M${x1},${y1} L${x2},${y2}"/>`
    + heads.map(([x, y, dir]) => `<polygon class="hd ${role}" points="${headPoints(x, y, dir)}"/>`).join('')

  // The label of a flow
  const label = (x, y, text, anchor) =>
    `<text class="fx" x="${x}" y="${y}" text-anchor="${anchor || 'middle'}">${text}</text>`

  function overviewMarkup() {
    let s = ''
    ZONES.forEach(([role, x, w, title, subtitle]) => {
      s += `<g class="zone ${role}"><rect x="${x}" y="16" width="${w}" height="668" rx="20"/>`
        + `<text class="zt" x="${x + 22}" y="52">${title}</text>`
        + `<text class="zs" x="${x + 22}" y="74">${subtitle}</text></g>`
    })
    s += SCENES
    s += flow(486, 335, 316, 335, 'human', [[313, 335, 'l']]) + label(399, 323, 'Request for a photo')
    s += flow(312, 390, 482, 390, 'human', [[485, 390, 'r']]) + label(399, 413, 'Photo')
    s += flow(656, 280, 656, 224, 'human', [[656, 221, 'u']]) + label(644, 256, 'Recommendation', 'end')
    s += flow(716, 220, 716, 276, 'human', [[716, 279, 'd']]) + label(728, 256, 'Decision', 'start')
    s += flow(686, 540, 686, 452, 'sys', [[686, 449, 'u']]) + label(698, 502, 'Claim, photos', 'start')
    s += flow(890, 298, 1072, 298, 'ai', [[887, 298, 'l'], [1075, 298, 'r']])
      + label(981, 286, 'Photos →') + label(981, 320, '← Findings')
    s += flow(890, 430, 1072, 430, 'ai', [[887, 430, 'l'], [1075, 430, 'r']])
      + label(981, 418, 'Photos →') + label(981, 452, '← Findings')
    for (const key in NODES) {
      const n = NODES[key]
      const cy = n.y + n.h / 2
      const top = cy - (n.lines.length > 1 ? 12 : 2) - (n.hitl ? 14 : 0)
      s += `<g class="nd ${n.role}" data-key="${key}" tabindex="0" role="button" aria-label="${n.title}: details">`
        + `<rect class="box" x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="14"/>`
        + `<circle class="cbg" cx="${n.x + 46}" cy="${cy}" r="28"/>`
        + `<use href="#i-${n.icon}" class="ic" x="${n.x + 32}" y="${cy - 14}" width="28" height="28"/>`
        + `<text class="t" x="${n.x + 90}" y="${top}">${n.title}</text>`
      n.lines.forEach((line, i) => {
        s += `<text class="s" x="${n.x + 90}" y="${top + 24 + i * 20}">${line}</text>`
      })
      if (n.hitl) {
        s += `<g class="hitl"><rect x="${n.x + 90}" y="${top + 34}" width="146" height="24" rx="12"/>`
          + `<text x="${n.x + 163}" y="${top + 50.5}" text-anchor="middle">Human in the Loop</text></g>`
      }
      s += '</g>'
    }
    // CIB seven in the middle; its "AI agent" pill leads to the band below
    s += `<g class="nd hub" transform="translate(66,0)" data-key="seven" tabindex="0" role="button"
        aria-label="CIB seven: details">
      <rect class="box" x="420" y="280" width="400" height="168" rx="18"/>
      <circle class="cbg" cx="466" cy="322" r="26"/>
      <use href="#i-flow" class="ic" x="453" y="309" width="26" height="26"/>
      <text class="t" x="506" y="320">CIB seven</text>
      <text class="s" x="506" y="344">runs the case</text>
      <g class="pill proc">
        <rect x="438" y="364" width="174" height="68" rx="12"/>
        <use href="#i-flow" class="ic" x="452" y="376" width="20" height="20"/>
        <text class="pt" x="480" y="393">Process</text>
        <text class="ps" x="480" y="415">follows the model</text>
      </g>
      <g class="pill agent">
        <title>How the AI agent works</title>
        <rect x="628" y="364" width="176" height="68" rx="12"/>
        <use href="#i-spark" class="ic" x="642" y="375" width="22" height="22"/>
        <text class="pt" x="672" y="393">AI agent</text>
        <text class="ps" x="672" y="415">picks the step</text>
      </g>
    </g>`
    return s
  }

  /* ---------- Tooltips of the overview diagram ---------- */

  const stage = $('stage')
  const tip = $('tip')
  let tipKey = null

  function showTip(node) {
    const key = node.dataset.key
    const info = INFO[key]
    tipKey = key
    tip.innerHTML = `<b class="tip-title">${info.title}</b>`
      + info.text.map((p) => `<p>${p}</p>`).join('')
      + `<p class="tip-note">${info.inExample}</p>`
    tip.hidden = false
    // Centered on the box; below it in the upper half of the diagram, above it in the lower half
    const area = stage.getBoundingClientRect()
    const box = node.getBoundingClientRect()
    const width = tip.offsetWidth
    const height = tip.offsetHeight
    const left = Math.max(16, Math.min(box.left - area.left + box.width / 2 - width / 2, area.width - width - 16))
    const below = (box.top + box.height / 2) < (area.top + area.height / 2)
    tip.style.left = left + 'px'
    tip.style.top = Math.max(0, below ? box.bottom - area.top + 10 : box.top - area.top - height - 10) + 'px'
  }

  function hideTip() {
    tip.hidden = true
    tipKey = null
  }

  document.addEventListener('click', () => {
    if (tipKey) hideTip()
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && tipKey) hideTip()
  })

  function renderOverview() {
    const diagram = $('overviewDiagram')
    diagram.innerHTML = overviewMarkup()
    hideTip()
    diagram.querySelectorAll('[data-key]').forEach((node) => {
      node.addEventListener('mouseenter', () => showTip(node))
      node.addEventListener('mouseleave', hideTip)
      node.addEventListener('focus', () => showTip(node))
      node.addEventListener('blur', hideTip)
      node.addEventListener('click', (e) => {
        e.stopPropagation()
        showTip(node)
      })
      node.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          showTip(node)
        }
      })
    })
    // The "AI agent" pill jumps to the band below; the rest of CIB seven shows its tooltip
    const pill = diagram.querySelector('.pill.agent')
    if (pill) {
      pill.addEventListener('click', (e) => {
        e.stopPropagation()
        hideTip()
        $('agent').scrollIntoView({ block: 'start' })
      })
    }
  }

  /* ---------- How the AI agent works: the agent, its tools and a case played round by round ---------- */

  // The tools around the agent: position of the box, the link from the agent, the arrowheads at the tool and at
  // the agent, and the labels
  const TOOLS = [
    {
      key: 'check', role: 'ai', icon: 'aitask', x: 250, y: 94,
      link: 'M580,206 H540 V146 H504', toolHead: [500, 146, 'l'], agentHead: [580, 206, 'r'],
      title: 'Check photos', subtitle: 'image model, forensics', pill: 'AI service'
    },
    {
      key: 'request', role: 'human', icon: 'personphone', x: 940, y: 94,
      link: 'M860,206 H900 V146 H936', toolHead: [940, 146, 'r'], agentHead: [860, 206, 'l'],
      title: 'Request photos', subtitle: 'ask the customer', pill: 'Customer'
    },
    {
      key: 'submit', role: 'human', icon: 'personcheck', x: 250, y: 286,
      link: 'M580,270 H540 V338 H504', toolHead: [500, 338, 'l'], agentHead: [580, 270, 'r'],
      title: 'Submit', subtitle: 'a human decides', pill: 'Human in the Loop'
    },
    {
      key: 'close', role: 'sys', icon: 'check', x: 940, y: 286,
      link: 'M860,270 H900 V338 H936', toolHead: [940, 338, 'r'], agentHead: [860, 270, 'l'],
      title: 'Close the case', subtitle: 'summary for the claim file', pill: 'CIB seven'
    }
  ]

  // The sample cases: for each round the tool the agent picks and what it brings back
  const CASES = [
    {
      name: 'Case A',
      info: 'photos missing',
      rounds: [
        ['check', 'overview and license plate missing'],
        ['request', 'the customer sends an overview photo with the license plate'],
        ['check', 'now complete'],
        ['submit', 'the claims handler decides'],
        ['close', 'file note written']
      ]
    },
    {
      name: 'Case B',
      info: 'everything there',
      rounds: [
        ['check', 'all complete'],
        ['submit', 'the claims handler decides'],
        ['close', 'file note written']
      ]
    }
  ]

  const CAPTION_START = 'New claim from the claims system'
  const CAPTION_END = 'Letter to the customer, checked by a fixed rule'

  // An arrowhead of the agent band; the playback switches it by its id
  const agentHead = ([x, y, dir], cls, id) =>
    `<polygon class="ag-head ${cls}" id="${id}" points="${headPoints(x, y, dir)}"/>`

  function agentMarkup() {
    let s = '<rect class="ag-frame" x="190" y="40" width="1060" height="370" rx="26"/>'
      + '<text class="ag-frame-title" x="220" y="78">GUARDRAILS FROM CIB SEVEN · EVERY STEP LOGGED</text>'
    // The claim comes in on the left, the letter goes out on the right
    s += '<path class="ag-io" id="io-in" d="M24,238 H576"/>' + agentHead([580, 238, 'r'], 'io', 'head-in')
      + '<text class="ag-label" x="24" y="222">New claim</text>'
      + '<text class="ag-label-sub" x="24" y="262">from the claims system</text>'
    s += '<path class="ag-io" id="io-out" d="M860,238 H1424"/>' + agentHead([1428, 238, 'r'], 'io', 'head-out')
      + '<text class="ag-label" x="1428" y="222" text-anchor="end">Letter to the customer</text>'
      + '<text class="ag-label-sub" x="1428" y="262" text-anchor="end">written and checked</text>'
    // A link from the agent to each tool: the task goes out, the result comes back
    TOOLS.forEach((tool) => {
      s += `<path class="ag-link" id="link-${tool.key}" d="${tool.link}"/>`
        + agentHead(tool.toolHead, '', 'head-tool-' + tool.key)
        + agentHead(tool.agentHead, '', 'head-agent-' + tool.key)
    })
    // The tools, each with a counter of how often the agent picked it
    TOOLS.forEach((tool) => {
      const { x, y } = tool
      const pillWidth = Math.round(tool.pill.length * 7.3 + 24)
      s += `<g class="ag-tool ${tool.role}" id="tool-${tool.key}">`
        + `<rect class="box" x="${x}" y="${y}" width="250" height="104" rx="14"/>`
        + `<circle class="cbg" cx="${x + 42}" cy="${y + 52}" r="25"/>`
        + `<use href="#i-${tool.icon}" class="ic" x="${x + 29}" y="${y + 39}" width="26" height="26"/>`
        + `<text class="t" x="${x + 80}" y="${y + 36}">${tool.title}</text>`
        + `<text class="s" x="${x + 80}" y="${y + 57}">${tool.subtitle}</text>`
        + `<g class="ag-pill"><rect x="${x + 80}" y="${y + 68}" width="${pillWidth}" height="24" rx="12"/>`
        + `<text x="${x + 80 + pillWidth / 2}" y="${y + 84.5}" text-anchor="middle">${esc(tool.pill)}</text></g>`
        + `<g class="ag-count" id="count-${tool.key}"><circle cx="${x + 246}" cy="${y + 4}" r="17"/>`
        + `<text x="${x + 246}" y="${y + 9}" text-anchor="middle"></text></g>`
        + '</g>'
    })
    // The agent in the middle
    s += '<g class="ag-core" id="agentCore"><rect x="580" y="186" width="280" height="104" rx="20"/>'
      + '<circle class="cbg" cx="626" cy="238" r="26"/>'
      + '<use href="#i-spark" class="ic" x="612" y="224" width="28" height="28"/>'
      + '<text class="t" x="666" y="234">AI agent</text>'
      + '<text class="s" x="666" y="258">picks the next step</text></g>'
      + '<text class="ag-loop" x="720" y="318" text-anchor="middle">↻ picks again after every result</text>'
    return s
  }

  /* Playback: one case round by round, once and only when the button is pressed; "Restart" plays it again */

  const STATES = ['active', 'back', 'thinking', 'working', 'dimmed', 'shown', 'gone']
  let caseIndex = 0
  let run = 0 // counts the playbacks; a newer one (or a reset) stops the older one
  let visible = false // the agent band is on screen
  let finished = false // the last playback reached the letter
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  function clearStates() {
    $('agentDiagram').querySelectorAll(STATES.map((state) => '.' + state).join(','))
      .forEach((element) => element.classList.remove(...STATES))
  }

  async function play() {
    const token = ++run
    const rounds = CASES[caseIndex].rounds
    const caption = $('agentCaption')
    const goOn = () => token === run && visible
    const on = (id, ...states) => $(id).classList.add(...states)
    const off = (id, ...states) => $(id).classList.remove(...states)
    clearStates()
    const button = $('agentPlay')
    button.textContent = '↻ Restart'
    button.classList.remove('ready')
    const counts = {}
    finished = false
    on('io-in', 'active')
    on('head-in', 'active')
    caption.innerHTML = `<b>${esc(CAPTION_START)}</b>`
    await wait(1700)
    if (!goOn()) return
    off('io-in', 'active')
    off('head-in', 'active')
    for (let i = 0; i < rounds.length; i++) {
      const [key, result] = rounds[i]
      const tool = TOOLS.find((t) => t.key === key)
      const title = `<b>Round ${i + 1} · ${esc(tool.title)}</b>`
      // The agent picks a tool
      on('agentCore', 'thinking')
      await wait(900)
      if (!goOn()) return
      off('agentCore', 'thinking')
      // The task flows to the tool
      caption.innerHTML = title
      TOOLS.forEach((t) => {
        if (t.key !== key) on('tool-' + t.key, 'dimmed')
      })
      on('link-' + key, 'active')
      on('head-tool-' + key, 'active')
      on('head-agent-' + key, 'gone')
      await wait(1300)
      if (!goOn()) return
      off('link-' + key, 'active')
      off('head-tool-' + key, 'active')
      off('head-agent-' + key, 'gone')
      // The tool works
      on('tool-' + key, 'active', 'working')
      await wait(1100)
      if (!goOn()) return
      off('tool-' + key, 'working')
      counts[key] = (counts[key] || 0) + 1
      $('count-' + key).querySelector('text').textContent = counts[key] + '×'
      on('count-' + key, 'shown')
      // The result flows back
      on('link-' + key, 'active', 'back')
      on('head-agent-' + key, 'active')
      on('head-tool-' + key, 'gone')
      caption.innerHTML = `${title} <span class="result">→ ${esc(result)}</span>`
      await wait(1400)
      if (!goOn()) return
      off('link-' + key, 'active', 'back')
      off('head-agent-' + key, 'active')
      off('head-tool-' + key, 'gone')
      off('tool-' + key, 'active')
      TOOLS.forEach((t) => off('tool-' + t.key, 'dimmed'))
      await wait(500)
      if (!goOn()) return
    }
    on('io-out', 'active')
    on('head-out', 'active')
    caption.innerHTML = `<b>${esc(CAPTION_END)}</b> <span class="result">· ${rounds.length} rounds</span>`
    finished = true
    await wait(2000)
    if (token !== run) return
    off('io-out', 'active')
    off('head-out', 'active')
  }

  // Initial state: nothing runs, the button says "Start" and stands out
  function reset() {
    run++
    finished = false
    clearStates()
    $('agentCaption').innerHTML = `<b>${esc(CAPTION_START)}</b>`
    const button = $('agentPlay')
    button.textContent = '▶ Start'
    button.classList.add('ready')
  }

  function renderAgentBand() {
    const cases = $('agentCases')
    cases.innerHTML = CASES.map((c, i) => `<button type="button" data-case="${i}" aria-pressed="${i === caseIndex}">`
      + `${esc(c.name)}<span>${esc(c.info)}</span></button>`).join('')
    cases.querySelectorAll('button').forEach((button) => button.addEventListener('click', () => {
      caseIndex = Number(button.dataset.case)
      renderAgentBand()
    }))
    $('agentDiagram').innerHTML = agentMarkup()
    reset()
  }

  $('agentPlay').addEventListener('click', () => {
    visible = true
    play()
  })

  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      const inView = entries[0].isIntersecting
      // No autoplay: whoever scrolls away during a playback finds "Start" again on return;
      // a finished playback stays with its counters.
      if (inView && !visible) {
        visible = true
      } else if (!inView && visible) {
        visible = false
        if (!finished) reset()
      }
    }, { threshold: 0.35 }).observe($('agentDiagram'))
  } else {
    visible = true
  }

  /* ---------- Dynamic instead of static: tabs for the model with the agent and the one without ---------- */

  function showModel(withAgent, focus) {
    $('tabWith').setAttribute('aria-selected', String(withAgent))
    $('tabWith').tabIndex = withAgent ? 0 : -1
    $('tabWithout').setAttribute('aria-selected', String(!withAgent))
    $('tabWithout').tabIndex = withAgent ? -1 : 0
    $('panelWith').hidden = !withAgent
    $('panelWithout').hidden = withAgent
    if (focus) $(withAgent ? 'tabWith' : 'tabWithout').focus()
  }

  $('tabWith').addEventListener('click', () => showModel(true))
  $('tabWithout').addEventListener('click', () => showModel(false))
  $('modelTabs').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      showModel($('panelWith').hidden, true)
    }
  })

  renderOverview()
  renderAgentBand()
})()
