"""Generates the HyperFlow architecture diagrams, as specified.

Two drawings of the same system, both describing the end state defined by the
OpenSpec change `v1-parity-opencode-2` (17 capability specs), not the current
partial build:

  docs/diagrams/hyperflow-architecture.svg  the full inner workings
  docs/diagrams/hyperflow-overview.svg      one project, condensed
  docs/diagrams/hyperflow-user-flow.svg     what the user types and decides

Run from the repository root:  python3 scripts/diagrams/gen_hyperflow_svg.py
"""

from pathlib import Path

AMBER, AMBER_FILL, AMBER_SOFT = "#D97706", "#FEF3C7", "#FFFBF0"
INK, MUTED, GREY_FILL, PAGE, LIGHT = "#111111", "#555555", "#EDEAE3", "#F7F5F0", "#888888"
FONT = "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
W = 760
Y0 = 56  # room for the title

out: list[str] = []


def esc(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def text(x, y, s, size=8, fill=INK, anchor="middle", weight=None):
    w = f' font-weight="{weight}"' if weight else ""
    out.append(
        f'<text x="{x}" y="{y + Y0}" font-family="{FONT}" font-size="{size}" '
        f'fill="{fill}" text-anchor="{anchor}"{w}>{esc(s)}</text>'
    )


def box(x, y, w, h, title, subs=(), accent=False, dashed=False, tsize=9):
    stroke = AMBER if accent else (LIGHT if dashed else INK)
    fill = AMBER_FILL if accent else GREY_FILL
    dash = ' stroke-dasharray="3,2"' if dashed else ""
    out.append(
        f'<rect x="{x}" y="{y + Y0}" width="{w}" height="{h}" stroke="{stroke}" '
        f'stroke-width="1" fill="{fill}" rx="1"{dash}/>'
    )
    lines = 1 + len(subs)
    top = y + h / 2 - (lines - 1) * 6 + 3
    text(x + w / 2, top, title, tsize, MUTED if dashed else INK, weight=None if dashed else "600")
    for i, s in enumerate(subs):
        text(x + w / 2, top + 12 * (i + 1), s, 7.5, MUTED)


def group(x, y, w, h, label, accent=False):
    stroke = AMBER if accent else INK
    sw = 1.5 if accent else 1
    out.append(
        f'<rect x="{x}" y="{y + Y0}" width="{w}" height="{h}" stroke="{stroke}" '
        f'stroke-width="{sw}" fill="none" stroke-dasharray="5,3" rx="1"/>'
    )
    text(x + 20, y + 13, label, 7, AMBER if accent else MUTED, anchor="start")


def line(points, color=INK, dashed=False, head=True):
    pts = " ".join(f"{px},{py + Y0}" for px, py in points)
    marker = {INK: "a-ink", AMBER: "a-amber", LIGHT: "a-grey"}[color]
    dash = ' stroke-dasharray="3,2"' if dashed else ""
    end = f' marker-end="url(#{marker})"' if head else ""
    out.append(f'<polyline points="{pts}" stroke="{color}" stroke-width="1" fill="none"{dash}{end}/>')


def tag(x, y, s, color=MUTED, size=7):
    """A line label on a page-coloured patch."""
    w = len(s) * size * 0.6 + 8
    out.append(f'<rect x="{x - w / 2}" y="{y - size + Y0 - 2}" width="{w}" height="{size + 5}" fill="{PAGE}"/>')
    text(x, y, s, size, color)


def diamond(cx, cy, hw, hh, label):
    pts = f"{cx},{cy - hh + Y0} {cx + hw},{cy + Y0} {cx},{cy + hh + Y0} {cx - hw},{cy + Y0}"
    out.append(f'<polygon points="{pts}" stroke="{AMBER}" stroke-width="1" fill="{AMBER_FILL}"/>')
    text(cx, cy + 3, label, 8, INK, weight="600")


def ellipse(cx, cy, rx, ry, label, sub=None):
    out.append(
        f'<ellipse cx="{cx}" cy="{cy + Y0}" rx="{rx}" ry="{ry}" stroke="{AMBER}" '
        f'stroke-width="1.5" fill="{AMBER_FILL}"/>'
    )
    if sub:
        text(cx, cy - 1, label, 9, AMBER, weight="600")
        text(cx, cy + 10, sub, 7, MUTED)
    else:
        text(cx, cy + 4, label, 9, AMBER, weight="700")


def legend(y, entries):
    x = 40
    for label, color, dashed in entries:
        line([(x, y), (x + 30, y)], color, dashed=dashed)
        text(x + 36, y + 3, label, 7, MUTED, anchor="start")
        x += 36 + len(label) * 4.2 + 30


def save(path, height):
    h = height + Y0
    head = f'''<svg viewBox="0 0 {W} {h}" width="{W}" height="{h}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <marker id="a-ink" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path d="M0,0 L8,4 L0,8 z" fill="{INK}"/></marker>
    <marker id="a-amber" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path d="M0,0 L8,4 L0,8 z" fill="{AMBER}"/></marker>
    <marker id="a-grey" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path d="M0,0 L8,4 L0,8 z" fill="{MUTED}"/></marker>
  </defs>
  <rect width="{W}" height="{h}" fill="{PAGE}"/>'''
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(head + "\n  " + "\n  ".join(out) + "\n</svg>\n")
    out.clear()


def inputs():
    box(40, 10, 150, 34, "Packaged assets", ("16 agents · 21 bodies · skills",), tsize=8.5)
    ellipse(300, 27, 78, 18, "/hf-* command", "21 commands · OpenCode 2")
    ellipse(460, 27, 78, 18, "hf_* tool call", "43 tools · the model")
    box(570, 10, 150, 34, "hyperflow CLI", ("5 package commands",), tsize=8.5)
    line([(300, 45), (300, 58), (380, 58), (380, 76)])
    line([(460, 45), (460, 58), (380, 58)], head=False)


# ====================================================================== full
def full():
    text(40, -26, "HyperFlow · plugin, kernel and workflow, end to end", 12, INK, anchor="start", weight="700")
    text(40, -12, "as specified: OpenSpec change v1-parity-opencode-2 · 17 capabilities · OpenCode 2 host", 7.5, MUTED, anchor="start")
    inputs()

    # ------------------------------------------------------------ entry
    box(60, 76, 200, 44, "Packaged content", ("command bodies · skills", "registered, never installed"), tsize=8.5)
    box(290, 76, 180, 44, "HyperFlowPlugin.setup", ("stable id · one host seam", "root from host location"), tsize=8.5)
    box(500, 76, 210, 44, "Installer + doctor", ("agents only · plugins entry · idempotent", "doctor read-only · measured counts"), tsize=8.5)
    line([(115, 44), (115, 76)], LIGHT, dashed=True)
    line([(260, 98), (290, 98)])
    line([(645, 44), (645, 76)])

    # ------------------------------------------------------------ registration
    group(30, 140, 700, 104, "Registration · src/plugin · the only layer that imports @opencode/plugin")
    line([(380, 120), (380, 162)], head=False)
    line([(123, 162), (639, 162)], head=False)
    for cx in (123, 295, 467, 639):
        line([(cx, 162), (cx, 172)])
    box(48, 172, 150, 44, "Tool registry", ("43 entries · one namespace", "zod → JSON Schema"), tsize=8.5)
    box(220, 172, 150, 44, "Command registry", ("21 commands", "preflight before effects"), tsize=8.5)
    box(392, 172, 150, 44, "Skill registry", ("PRD skills, packaged", "resolve with no install"), tsize=8.5)
    box(564, 172, 150, 44, "Session context", ("phase · blockers · next", "effective phase rules"), tsize=8.5)
    text(380, 236, "teardown releases every registration · a reload registers each one once", 7, MUTED)

    # ------------------------------------------------------------ the two gates
    line([(295, 216), (295, 270)])
    diamond(295, 290, 62, 20, "Preflight ok?")
    line([(357, 290), (380, 290)], LIGHT, dashed=True)
    tag(368, 286, "no")
    box(380, 272, 140, 36, "refused", ("blockers · nothing written",), dashed=True, tsize=8.5)
    line([(295, 310), (295, 330)])
    tag(305, 324, "yes")
    box(195, 330, 200, 36, "Command module", ("21 · kernel-mediated",), tsize=8.5)

    line([(123, 216), (123, 394)])
    box(48, 394, 150, 36, "hf_* tool", ("structured refusal · evidence",), tsize=8.5)

    line([(639, 216), (639, 262)])
    box(559, 262, 160, 44, "Permission assertion", ("before destructive ops", "deploy always denied"), accent=True, tsize=8.5)
    line([(639, 306), (639, 322)])
    box(559, 322, 160, 52, "Phase rules + grants", ("9 phase rows · paths, ops", "10 approval kinds", "bugfix · refactor gates"), tsize=8.5)
    text(639, 386, "permitted → host edit runs", 7, MUTED)
    line([(639, 392), (639, 452)], LIGHT, dashed=True)
    tag(639, 424, "reads phase", MUTED, 6.5)

    # ------------------------------------------------------------ kernel
    line([(295, 366), (295, 452)])
    line([(123, 430), (123, 452)])
    tag(123, 444, "tools never move the phase", MUTED, 6.5)
    box(48, 452, 664, 46, "WorkflowKernel · the single phase authority",
        ("legal transition table over 21 phases · illegal pairs refused · implementation entry: stack, approvals, task",
         "atomic state.json · durable approvals · audit log · blockers returned, not thrown · migrations v1 → v2"),
        accent=True)
    text(48, 512, "a repository check fails the build on any phase write outside the kernel", 7, MUTED, anchor="start")

    # ------------------------------------------------------------ workflow
    group(30, 530, 700, 706, "Workflow phases · every advance a legal kernel transition", accent=True)
    line([(380, 498), (380, 554)])
    tag(380, 540, "every phase change")

    box(250, 554, 260, 46, "Intake · /hf-init · /hf-load-prd", ("state bootstrapped · stack detected", "PRD → specs · questions · decisions"), tsize=8.5)
    box(48, 554, 170, 46, "Stack per repository", ("detected, never merged", "unknown → asked"), tsize=8.5)
    line([(218, 577), (250, 577)])
    box(542, 554, 170, 46, "Workspace manifest", ("repos · roles · one primary", "PRD from registered only"), dashed=True, tsize=8.5)
    line([(542, 577), (510, 577)], LIGHT, dashed=True)

    line([(380, 600), (380, 620)])
    box(250, 620, 260, 46, "Clarify · /hf-clarify · /hf-spec", ("blocking questions stay mandatory", "only low-risk ones are deferred"), tsize=8.5)
    box(48, 620, 170, 46, "Decisions", ("conflicts superseded,", "never duplicated"), tsize=8.5)
    line([(250, 643), (218, 643)])

    line([(380, 666), (380, 686)])
    box(250, 686, 260, 46, "Plan · /hf-plan · /hf-replan", ("versions form a preserved chain", "activation needs confirmation"), tsize=8.5)
    box(542, 686, 170, 46, "Plan comparison", ("assumptions · risk · coverage", "task graph · migration"), tsize=8.5)
    line([(510, 709), (542, 709)])
    tag(526, 704, "re-plan", MUTED, 6.5)

    line([(380, 732), (380, 752)])
    box(250, 752, 260, 46, "Tasks + test map", ("graph: deps · files · repo · derived", "browser slot · nothing installed"), tsize=8.5)
    box(48, 752, 170, 46, "Change workflows", ("/hf-bugfix · /hf-refactor", "own spec · own task"), tsize=8.5)
    line([(218, 775), (250, 775)])

    # implement
    group(44, 808, 672, 156, "Implement · /hf-implement · task lifecycle")
    line([(380, 798), (380, 828), (155, 828), (155, 836)])
    box(60, 836, 190, 46, "Begin", ("targeted test must fail", "refusal changes nothing"), tsize=8.5)
    box(285, 836, 190, 46, "Record attempt", ("red → repair · ≤ 3", "then blocked, summarized"), tsize=8.5)
    box(510, 836, 190, 46, "Complete", ("green + related suite", "evidence written"), tsize=8.5)
    line([(250, 859), (285, 859)])
    line([(475, 859), (510, 859)])
    line([(330, 882), (330, 894), (430, 894), (430, 882)], AMBER)
    tag(380, 898, "repair", AMBER, 6.5)
    box(60, 910, 190, 46, "/hf-loop", ("stops at checkpoint · blocker", "repair limit · names it"), tsize=8.5)
    box(510, 910, 190, 46, "Parallel execution", ("child sessions · isolated copies", "deterministic merge · resumable"), tsize=8.5)
    line([(155, 910), (155, 882)])
    line([(605, 910), (605, 882)])
    text(380, 930, "a premature production edit", 6.5, MUTED)
    text(380, 940, "is denied until the regression or", 6.5, MUTED)
    text(380, 950, "characterization precondition holds", 6.5, MUTED)
    line([(700, 859), (722, 859), (722, 975), (380, 975), (380, 990)])

    # verify
    box(250, 990, 260, 46, "Verify · /hf-verify", ("16 gates · thresholds · evidence each", "setup-required is never failed"), accent=True, tsize=8.5)
    box(48, 990, 170, 46, "Advanced evidence", ("fuzz executed, seeded", "ablation per mutant · drift"), tsize=8.5)
    line([(218, 1013), (250, 1013)])
    box(542, 990, 170, 46, "Browser e2e", ("optional gate · server only", "if host + stack support it"), dashed=True, tsize=8.5)
    line([(542, 1013), (510, 1013)], LIGHT, dashed=True)

    line([(380, 1036), (380, 1042)])
    diamond(380, 1060, 62, 18, "Required pass?")
    line([(442, 1060), (542, 1060)], LIGHT, dashed=True)
    tag(490, 1056, "no")
    box(542, 1044, 170, 34, "VERIFYING", ("report · review · fix, rerun",), dashed=True, tsize=8.5)
    line([(380, 1078), (380, 1100)])
    tag(390, 1092, "yes")

    # ship
    box(250, 1100, 260, 58, "Ship · /hf-ship", ("failing required gate → refused, named", "dirty tree → explicit confirmation", "notes · rollback · migration · observability"), accent=True, tsize=8.5)
    box(542, 1100, 170, 58, "CI per provider", ("derived: stack + gates", ".hyperflow/ci/<provider>.yml", "fuzz smoke advisory"), tsize=8.5)
    line([(510, 1129), (542, 1129)])
    box(48, 1100, 170, 58, "Release actions", ("publish · tag · deploy", "instructions behind approval", "deploy denied, every phase"), dashed=True, tsize=8.5)
    line([(250, 1129), (218, 1129)], LIGHT, dashed=True)

    line([(380, 1158), (380, 1180)])
    box(250, 1180, 260, 36, "Handoff · /hf-handoff", ("phase · evidence · next legal action",), tsize=8.5)

    # ------------------------------------------------------------ outputs
    line([(380, 1216), (380, 1256)])
    box(150, 1256, 460, 46, ".hyperflow/ · versioned, committable",
        ("state · audit · approvals · specs · plans · tasks · test map",
         "verification/ · ci/ · drift/ · fuzz/ · ablation/ · scheduler/ · telemetry/"),
        accent=True, tsize=8.5)
    box(48, 1322, 200, 46, "Telemetry", ("append-only events · local only", "summary → static report"), dashed=True, tsize=8.5)
    box(512, 1322, 200, 46, "Per-repository artifacts", ("evidence in its own repo", "aggregate in the primary"), dashed=True, tsize=8.5)
    line([(200, 1302), (200, 1322)], LIGHT, dashed=True)
    line([(560, 1302), (560, 1322)], LIGHT, dashed=True)
    line([(380, 1302), (380, 1372)])
    ellipse(380, 1390, 110, 18, "SHIP_READY", "artifacts only · deploying stays yours")
    text(380, 1424, "docs check: every documented count, command and field matches the shipped surface", 7, MUTED)

    legend(1450, [("flow", INK, False), ("repair loop", AMBER, False), ("control · side output", LIGHT, True)])
    save("docs/diagrams/hyperflow-architecture.svg", 1466)


# ====================================================================== overview
def overview():
    text(40, -26, "HyperFlow · one project, PRD to ship", 12, INK, anchor="start", weight="700")
    text(40, -12, "as specified: v1-parity-opencode-2 · command → preflight → kernel → artifacts, once per command", 7.5, MUTED, anchor="start")
    inputs()

    box(290, 76, 180, 40, "HyperFlowPlugin.setup", ("tools · commands · skills · hooks",), tsize=8.5)
    box(60, 76, 200, 40, "Packaged content", ("bodies + skills, registered",), tsize=8.5)
    line([(260, 96), (290, 96)])
    box(520, 76, 190, 40, "Installer + doctor", ("agents only · read-only checks",), dashed=True, tsize=8.5)
    line([(645, 44), (645, 76)], LIGHT, dashed=True)
    line([(115, 44), (115, 76)], LIGHT, dashed=True)

    group(30, 132, 700, 128, "Host seam · src/plugin · checked before anything runs")
    line([(380, 116), (380, 148)], head=False)
    line([(200, 148), (560, 148)], head=False)
    line([(200, 148), (200, 158)])
    line([(560, 148), (560, 158)])
    box(100, 158, 200, 40, "Command preflight", ("phase · approvals · gates",), tsize=8.5)
    box(460, 158, 200, 40, "Permission assertion", ("9 phase rows · 10 grants",), accent=True, tsize=8.5)
    line([(135, 198), (135, 212)], LIGHT, dashed=True)
    box(60, 212, 150, 34, "refused", ("blockers · nothing written",), dashed=True, tsize=8.5)
    line([(630, 198), (630, 212)], LIGHT, dashed=True)
    box(550, 212, 160, 34, "refused · deploy denied", ("names phase · target · rule",), dashed=True, tsize=8)
    line([(250, 198), (250, 252)], head=False)
    line([(520, 198), (520, 252)], head=False)
    line([(250, 252), (520, 252)], head=False)
    line([(380, 252), (380, 286)])

    box(230, 286, 300, 46, "WorkflowKernel", ("the only phase writer · legal table, 21 phases", "atomic state · approvals · audit"), accent=True, tsize=9)

    group(30, 358, 700, 322, "Workflow · one command per phase", accent=True)
    line([(380, 332), (380, 382)])
    rows = [
        (382, "Intake", "load PRD → specs · questions · decisions"),
        (430, "Clarify + plan", "decisions · versioned plan · comparison"),
        (478, "Tasks + test map", "dependency graph · test commands"),
        (526, "Implement", "begin red → attempt ≤ 3 → complete green"),
        (574, "Verify", "16 gates · evidence · setup-required ≠ failed"),
    ]
    for i, (y, title, sub) in enumerate(rows):
        box(230, y, 300, 36, title, (sub,), accent=(title == "Implement"), tsize=8.5)
        if i < len(rows) - 1:
            line([(380, y + 36), (380, y + 48)])
    box(552, 382, 160, 36, "Workspace", ("registered repos only",), dashed=True, tsize=8.5)
    line([(552, 400), (530, 400)], LIGHT, dashed=True)
    box(48, 478, 160, 36, "Bugfix · refactor", ("evidence before edits",), tsize=8.5)
    line([(208, 496), (230, 496)])
    box(48, 520, 160, 48, "/hf-loop", ("stops at checkpoint,", "blocker, repair limit"), tsize=8.5)
    line([(208, 544), (230, 544)])
    box(552, 520, 160, 48, "Parallel execution", ("isolated copies", "deterministic merge"), tsize=8.5)
    line([(552, 544), (530, 544)])

    line([(380, 610), (380, 620)])
    diamond(380, 638, 62, 18, "Required pass?")
    line([(318, 638), (208, 638)], LIGHT, dashed=True)
    tag(262, 634, "no")
    box(48, 622, 160, 34, "VERIFYING", ("fix, verify again",), dashed=True, tsize=8.5)
    line([(128, 622), (128, 568)], AMBER)
    tag(128, 600, "fix", AMBER, 6.5)
    line([(380, 656), (380, 704)])
    tag(390, 668, "yes")

    box(250, 704, 260, 40, "Ship", ("release · rollback · checklists · CI",), accent=True, tsize=9)
    box(552, 704, 160, 40, "publish · tag · deploy", ("instructions behind approval",), dashed=True, tsize=8)
    line([(510, 724), (552, 724)], LIGHT, dashed=True)
    line([(380, 744), (380, 764)])
    box(200, 764, 360, 46, ".hyperflow/ · versioned, committable",
        ("state · specs · plans · tasks · verification", "ci · drift · telemetry · handoff"), accent=True, tsize=8.5)
    box(48, 770, 130, 34, "Telemetry", ("events → report",), dashed=True, tsize=8.5)
    line([(200, 787), (178, 787)], LIGHT, dashed=True)
    line([(380, 810), (380, 830)])
    ellipse(380, 848, 104, 18, "SHIP_READY", "artifacts only · deploy stays yours")

    legend(892, [("flow", INK, False), ("back to an earlier phase", AMBER, False), ("control · side output", LIGHT, True)])
    save("docs/diagrams/hyperflow-overview.svg", 908)


# ====================================================================== user flow
def you(x, y, w, h, title, subs=()):
    """A step that is the user's decision, not HyperFlow's."""
    out.append(
        f'<rect x="{x}" y="{y + Y0}" width="{w}" height="{h}" stroke="{AMBER}" '
        f'stroke-width="1.5" fill="{AMBER_SOFT}" rx="1"/>'
    )
    lines = 1 + len(subs)
    top = y + h / 2 - (lines - 1) * 6 + 3
    text(x + w / 2, top, title, 8.5, AMBER, weight="600")
    for i, sub in enumerate(subs):
        text(x + w / 2, top + 12 * (i + 1), sub, 7.5, MUTED)


def user_flow():
    text(40, -26, "HyperFlow · using it, one feature from PRD to release", 12, INK, anchor="start", weight="700")
    text(40, -12, "as specified: what you type and what you decide · every other step is HyperFlow's, checked by the kernel", 7.5, MUTED, anchor="start")

    ellipse(380, 27, 110, 18, "You", "a repository · a PRD or an idea")
    line([(380, 45), (380, 60)])
    box(250, 60, 260, 40, "npx opencode-hyperflow install", ("16 agents · plugin entry · .hyperflow/",), tsize=8.5)
    box(550, 60, 170, 40, "doctor", ("checks the install, read-only",), dashed=True, tsize=8.5)
    line([(510, 80), (550, 80)], LIGHT, dashed=True)
    line([(380, 100), (380, 118)])
    box(250, 118, 260, 40, "Open OpenCode", ("session shows phase · blockers · next",), tsize=8.5)
    line([(380, 158), (380, 200)])

    group(222, 176, 508, 990, "", accent=True)
    # Right-aligned so the entry line does not cross it.
    text(710, 189, "In a session · you type a command, HyperFlow does the rest", 7, AMBER, anchor="end")

    def step(y, title, sub, accent=False, h=40):
        box(250, y, 260, h, title, sub, accent=accent, tsize=8.5)

    def arrow(y1, y2):
        line([(380, y1), (380, y2)])

    step(200, "/hf-init", ("state · folders · stack detected",))
    you(550, 200, 170, 40, "You pick the stack", ("only if it can't be detected",))
    line([(550, 220), (510, 220)], AMBER)
    arrow(240, 262)
    step(262, "/hf-load-prd <file> · /hf-spec <idea>", ("PRD → specs · questions · decisions",))
    arrow(302, 324)
    step(324, "/hf-clarify", ("answers become decisions",))
    you(550, 321, 170, 46, "You answer", ("blocking questions must be;", "low-risk ones can wait"))
    line([(550, 344), (510, 344)], AMBER)
    arrow(364, 386)
    diamond(380, 404, 60, 18, "Specs right?")
    line([(320, 404), (236, 404), (236, 344), (250, 344)], AMBER)
    tag(278, 400, "no", AMBER)
    arrow(422, 440)
    tag(420, 432, "yes · you approve")

    step(440, "/hf-plan", ("architecture · risks · spec coverage",))
    arrow(480, 502)
    diamond(380, 520, 60, 18, "Plan right?")
    line([(440, 520), (550, 520)])
    tag(495, 516, "no")
    box(550, 500, 170, 40, "/hf-replan <feedback>", ("new version + comparison",), tsize=8.5)
    line([(635, 500), (635, 460), (510, 460)], AMBER)
    arrow(538, 556)
    tag(420, 548, "yes · you approve")

    step(556, "/hf-tasks", ("dependency graph · files · repo",))
    arrow(596, 618)
    step(618, "/hf-testmap", ("test commands · missing deps listed",))
    arrow(658, 680)
    step(680, "/hf-next", ("picks the next ready task",))
    arrow(720, 742)
    step(742, "/hf-implement · or /hf-loop", ("a failing test first · ≤ 3 repairs",), accent=True)
    you(550, 739, 170, 46, "You approve when asked", ("install · migration · delete", "security-critical code"))
    line([(550, 762), (510, 762)], AMBER)
    arrow(782, 800)
    diamond(380, 818, 60, 18, "Tasks left?")
    line([(320, 818), (236, 818), (236, 700), (250, 700)], AMBER)
    tag(278, 814, "yes", AMBER)
    arrow(836, 856)
    tag(392, 848, "no")

    step(856, "/hf-verify", ("16 gates · evidence for each",))
    arrow(896, 918)
    diamond(380, 936, 62, 18, "Required pass?")
    line([(442, 936), (530, 936), (530, 772), (510, 772)], AMBER)
    tag(486, 932, "no · fix", AMBER)
    arrow(954, 972)
    tag(392, 966, "yes")
    step(972, "/hf-review", ("findings cite evidence · read-only",))
    arrow(1012, 1034)
    step(1034, "/hf-ship", ("notes · rollback · checklists · CI", "you confirm a dirty tree"), accent=True, h=46)
    you(550, 1034, 170, 46, "You publish · tag · deploy", ("after the approval,", "outside HyperFlow"))
    line([(510, 1057), (550, 1057)], AMBER)
    arrow(1080, 1102)
    step(1102, "/hf-handoff", ("the next session starts here",))

    # anytime
    group(30, 176, 184, 140, "Anytime")
    box(47, 200, 150, 44, "/hf-status", ("phase · blockers · next", "metrics summary"), tsize=8.5)
    box(47, 256, 150, 44, "/hf-reset", ("soft · task", "full needs your approval"), tsize=8.5)

    group(30, 600, 184, 196, "Other ways in")
    box(47, 624, 150, 44, "/hf-bugfix <report>", ("its regression test", "must fail first"), tsize=8.5)
    box(47, 680, 150, 44, "/hf-refactor <goal>", ("characterization first", "behaviour drift checked"), tsize=8.5)
    box(47, 736, 150, 44, "/hf-fuzz · /hf-ablate", ("seeded fuzz", "mutation sensitivity"), tsize=8.5)
    text(122, 810, "all run through implement", 6.5, MUTED)
    text(122, 820, "and count toward verify", 6.5, MUTED)

    line([(380, 1142), (380, 1192)])
    ellipse(380, 1210, 110, 18, "Released", "by you · HyperFlow never deploys")

    # legend
    line([(40, 1256), (70, 1256)])
    text(76, 1259, "next step", 7, MUTED, anchor="start")
    line([(140, 1256), (170, 1256)], AMBER)
    text(176, 1259, "back to an earlier step · your input", 7, MUTED, anchor="start")
    out.append(f'<rect x="352" y="{1250 + Y0}" width="22" height="12" stroke="{AMBER}" stroke-width="1.5" fill="{AMBER_SOFT}" rx="1"/>')
    text(380, 1259, "your decision", 7, MUTED, anchor="start")
    out.append(f'<rect x="452" y="{1250 + Y0}" width="22" height="12" stroke="{LIGHT}" stroke-width="1" fill="{GREY_FILL}" rx="1" stroke-dasharray="3,2"/>')
    text(480, 1259, "optional · side output", 7, MUTED, anchor="start")
    save("docs/diagrams/hyperflow-user-flow.svg", 1272)


if __name__ == "__main__":
    full()
    overview()
    user_flow()
