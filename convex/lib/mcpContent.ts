import { APP_MIME_TYPE, type McpResource, type McpSkill } from "./mcpServer";

/**
 * What the MCP server hands an agent besides its tools: the skill that teaches it to
 * build and run the team's automations (Skills extension), and the page that shows a
 * run's progress in the chat (MCP Apps extension).
 */

/** A change to an automation, as change_automation takes it (automations.change). */
const stepId = (description: string) => ({ type: "string", minLength: 1, description }) as const;
const stepIds = (description: string) =>
  ({ type: "array", minItems: 1, items: { type: "string", minLength: 1 }, description }) as const;
const TRIGGER = {
  type: "object",
  description:
    'What starts it: kind is a trigger kind as list_step_types names it, with or without "trigger:" (so "upload" for trigger:upload), and the settings describe_step_type gives for that kind sit beside it.',
  properties: { kind: { type: "string", minLength: 1 } },
  required: ["kind"],
  additionalProperties: true,
} as const;
const SETTINGS = {
  type: "object",
  description:
    "The step's settings by name, as describe_step_type gives them for its kind. Leave file settings out: each step takes the nearest fitting file before it.",
  additionalProperties: true,
} as const;

/** One exact shape per kind of change, so every edit change_automation makes is in its schema. */
function operation(
  op: string,
  description: string,
  properties: Record<string, unknown> = {},
  required: string[] = [],
) {
  return {
    type: "object",
    title: op,
    description,
    properties: { op: { type: "string", const: op }, ...properties },
    required: ["op", ...required],
    additionalProperties: false,
  } as const;
}

/**
 * One change in change_automation's operations. The shapes are operationValidator in
 * convex/schema.ts; each is spelled out so a client sees every edit the tool can make.
 */
export const OPERATION_SCHEMA = {
  description:
    "One change, by op. With several triggers, each run does only the steps its trigger starts: add a step with after set to a trigger id to start a branch from it, or connect a trigger id to a step nothing else feeds.",
  oneOf: [
    operation(
      "add",
      "Adds a step.",
      {
        type: {
          type: "string",
          minLength: 1,
          description: 'Its kind, such as "step:video-caption".',
        },
        id: stepId("An id for the new step; left out, one is made."),
        after: stepId("The step or trigger it follows."),
        before: stepId("A step it goes in front of."),
        branch: {
          type: "string",
          description: 'Which line of an If it follows: "yes", "no" or "failed".',
        },
        settings: SETTINGS,
        label: { type: "string", description: "The name it shows on the canvas." },
        join: stepIds("Other steps that also lead into it."),
      },
      ["type"],
    ),
    operation("remove", "Removes steps.", { ids: stepIds("The steps to remove.") }, ["ids"]),
    operation(
      "connect",
      "Leads one step or trigger into another.",
      {
        source: stepId("The step or trigger the line starts from."),
        target: stepId("The step it leads into."),
        branch: {
          type: "string",
          enum: ["yes", "no", "failed"],
          description: "From an If, which line.",
        },
      },
      ["source", "target"],
    ),
    operation(
      "disconnect",
      "Removes the line between two steps.",
      { source: stepId("Where the line starts."), target: stepId("Where it ends.") },
      ["source", "target"],
    ),
    operation(
      "set",
      "Changes a step's settings; the ones given are merged in, and null clears one.",
      { id: stepId("The step."), settings: SETTINGS },
      ["id", "settings"],
    ),
    operation(
      "use",
      "Picks which file a step's file setting takes.",
      {
        id: stepId("The step."),
        field: { type: "string", minLength: 1, description: "The file setting." },
        from: { type: "string", minLength: 1, description: '"auto", "trigger" or a step id.' },
      },
      ["id", "field", "from"],
    ),
    operation(
      "rename",
      "Renames a step on the canvas.",
      { id: stepId("The step."), label: { type: "string" } },
      ["id", "label"],
    ),
    operation(
      "meet",
      "Sets how a step that two or more lines lead into takes their files.",
      {
        id: stepId("The step."),
        mode: {
          type: "string",
          enum: ["all", "source", "position", "first"],
          description:
            '"all" waits for every line and uses every file, "source" pairs files from the same upload, "position" pairs them in order, "first" uses whichever line finishes first.',
        },
      },
      ["id", "mode"],
    ),
    operation(
      "switch",
      "Turns one step off (its files go straight on) or back on.",
      { id: stepId("The step."), on: { type: "boolean" } },
      ["id", "on"],
    ),
    operation(
      "duplicate",
      "Copies steps, with the lines between them, beside the originals.",
      { ids: stepIds("The steps to copy.") },
      ["ids"],
    ),
    operation(
      "trigger",
      "Sets what starts it.",
      { trigger: TRIGGER, id: stepId("Which trigger to change; left out, the first.") },
      ["trigger"],
    ),
    operation(
      "addTrigger",
      'Adds another trigger, with the id "__trigger_2" and up.',
      { trigger: TRIGGER, starts: stepIds("Steps nothing else feeds that it starts.") },
      ["trigger"],
    ),
    operation(
      "removeTrigger",
      "Removes a trigger; removing the first makes the next one the first.",
      { id: stepId("The trigger.") },
      ["id"],
    ),
    operation("name", "Renames the automation.", { name: { type: "string", minLength: 1 } }, [
      "name",
    ]),
    operation("tidy", "Lays the steps out left to right on the canvas."),
  ],
} as const;

const SKILL_MD = `---
name: content-automations
description: Build, try, publish and run the team's content automations in takewon (clips, captions, reframing and other FFmpeg steps that run on the team's own toolkit). Use when asked to make or change an automation, switch one on, run one on a file, check how a run went, or approve one.
---

# Content automations

An automation runs by itself on the team's server: something starts it (a new upload, a watched folder, a schedule, its web address, another automation ending, or a person by hand), then plain steps run in order with nobody at the keyboard. No AI is spent per video unless the automation has an Agent step; you set the automation up once.

## Read before you change

1. \`list_automations\` for what the team has. \`describe_automation\` before changing one: it gives the steps in running order and what still stops it running.
2. \`list_step_types\` lists every trigger and step type in one line each. \`describe_step_type\` (such as \`step:video-caption\`) gives the settings one takes, before adding a step you have not used yet.

## Ask what only the person can decide

When the automation makes clips or reshapes video, ask which platforms it is for (TikTok, Instagram Reels, YouTube Shorts and so on) if they did not say, and what starts it. Choices that only shape the look, such as caption style, you may pick yourself; say what you picked.

## Build

- \`create_automation\` makes a new, empty one (switched off). \`change_automation\` sends every change for one request together; they are made in order and all are kept or none.
- Your changes are kept as a draft; the published version keeps running until the draft is published. Try it, then \`publish_automation\` when the person is happy with it, or leave it for them to publish in the dashboard, with the address you were given.
- Leave file settings empty: each step takes the nearest fitting file before it by itself. Logo, colour, font and music come from the team's brand kit on the Brand page. Never ask the person to type file links or placeholders.
- For several platforms, give each its own "Clips for a platform" step from the same start, with its own steps after it.
- An Approval step asks anyone on the team unless reviewers are named; it waits until someone decides.
- An Agent step (type \`agent\`) has the team's agent do one job that needs judgment, such as picking the best clips, writing a title or deciding whether a video fits a brief. It spends AI on every run, so add one only when the person asks for it or no plain step can do the job. Write \`prompt\` as the job in plain words and pick \`answer\`: \`text\`, \`yes-no\` (an If after it can branch on it), \`pick-files\` (only the files it picks go on) or \`fields\` (named values later steps read as \`{{steps.<id>.answer.<name>}}\`). \`files\` is \`each\` (one answer per file) or \`all\`. \`tools\` lets it run steps while it works: each names a \`step:<id>\` type, a \`name\` such as \`trim_video\`, \`whenToUse\`, the settings a person fixes in \`fixed\` and the ones it decides in \`decides\`, with \`askFirst\` when a person approves each use.
- One automation can have more than one trigger (say an upload and a schedule), all under its one on/off switch. Each trigger starts only the steps it is connected to, so two triggers can share the same steps or each start their own. \`addTrigger\` adds one; then add steps \`after\` its id. For automations that should run one after another, use a trigger that starts when another automation finishes instead.

## Try it

When \`change_automation\` reports no problems, try the draft: \`start_automation\` with \`version: "draft"\` on one of the team's uploads (\`list_uploads\`). Then \`check_run\` shows each step. If a step failed, read its error, fix what you can and try again; say plainly what you could not fix. A run waiting at an Approval step is working as built.

## Report

Say in plain words what starts it and what each step does, and for a run, what it made (how many clips) and any step that failed and why. No ids or JSON unless asked.

## Switch on

\`switch_automation\` with \`on: true\` makes it run by itself whenever what starts it happens. Do it when the person asks, or offer it once a published automation works. If it refuses, say why in plain words.

## Approvals

A run can stop at an Approval step or a workflow's review until someone decides. \`check_run\` shows it under \`approval\` and \`list_approvals\` lists every one waiting, with the files to look at. Show the person the files and let them decide: \`decide_approval\` with \`approve\` (the run carries on) or \`send_back\` (it stops there), only once they have said which. When sending back, pass \`reason\` with what they said should change; it shows on the run. Never decide an approval by yourself.

## When you can't fix it

When something is broken that you can't fix with these tools, or the person wants a human, offer to ask takewon support with \`ask_for_help\`. Show them the subject and message first and send it only once they agree. Write it in their words: what they tried, what happened, what they expected, with the automation's and run's names. Pick the category that fits. Give them the address it returns: the answer shows there and comes by email.

You do not post to social platforms, generate video from text, dub voices or make avatars.
`;

export const SKILLS: McpSkill[] = [
  {
    name: "content-automations",
    description:
      "Build, try and run the team's content automations in this dashboard (clips, captions, reframing and other FFmpeg steps that run on the team's own toolkit).",
    files: [
      {
        uri: "skill://content-automations/SKILL.md",
        name: "SKILL.md",
        title: "Content automations",
        description: "How to build, try and run the team's automations.",
        mimeType: "text/markdown",
        text: SKILL_MD,
      },
    ],
  },
];

export const RUN_APP_URI = "ui://takewon/run.html";

/**
 * A run's progress, shown in the chat by hosts with MCP Apps. It reads the tool result it
 * was opened with (start_automation or check_run), then asks check_run again every few
 * seconds until the run ends. While it goes it shows the steps; once done, the finished files,
 * playing in place when the chat allows the team's storage (its resource CSP), else opening
 * through the chat (ui/open-link). A run waiting at an approval shows the files
 * to look at and, for whoever may decide, Approve and Send back (decide_approval). Opened
 * from list_approvals, it lists every approval waiting instead. Plain HTML and script, nothing loaded from
 * elsewhere, and it takes the chat's own colours and fonts when the chat hands them over.
 */
const RUN_APP_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Run</title>
<style>
  :root { color-scheme: light;
    --text: var(--color-text-primary, #18181b); --muted: var(--color-text-secondary, #71717a); --faint: var(--color-text-tertiary, #a1a1aa);
    --track: var(--color-background-tertiary, #f0f0f1); --hover: var(--color-background-secondary, #f6f6f7);
    --accent: #4f46e5; --good: var(--color-text-success, #15803d); --bad: var(--color-text-danger, #b91c1c); --wait: var(--color-text-warning, #b45309);
    --font: var(--font-sans, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif); --radius: var(--border-radius-md, 8px); }
  :root[data-theme="dark"] { color-scheme: dark;
    --text: var(--color-text-primary, #f4f4f5); --muted: var(--color-text-secondary, #a1a1aa); --faint: var(--color-text-tertiary, #71717a);
    --track: var(--color-background-tertiary, #2a2a2e); --hover: var(--color-background-secondary, #232326);
    --accent: #818cf8; --good: var(--color-text-success, #4ade80); --bad: var(--color-text-danger, #f87171); --wait: var(--color-text-warning, #fbbf24); }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 16px 18px; font: 14px/1.45 var(--font); color: var(--text); background: transparent; -webkit-font-smoothing: antialiased; }
  h1 { font-size: 15px; font-weight: 600; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  h2 { font-size: 14px; font-weight: 600; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta { margin-top: 2px; font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .status { font-weight: 500; }
  .status.running { color: var(--accent); } .status.done, .status.approved { color: var(--good); }
  .status.failed, .status.cancelled, .status.sent { color: var(--bad); } .status.waiting { color: var(--wait); }
  .bar { height: 3px; margin-top: 12px; border-radius: 3px; background: var(--track); overflow: hidden; }
  .bar span { display: block; height: 100%; width: 0; background: var(--accent); border-radius: 3px; transition: width .4s ease; }
  ol, ul { list-style: none; margin: 14px 0 0; padding: 0; }
  li { display: flex; align-items: flex-start; gap: 10px; padding: 3px 0; }
  .icon { width: 16px; height: 16px; flex: none; margin-top: 2px; }
  .pending .name, .skipped .name { color: var(--faint); }
  .done .icon { color: var(--good); } .failed .icon { color: var(--bad); } .waiting_approval .icon { color: var(--wait); }
  .running .icon { color: var(--accent); animation: spin 1s linear infinite; } .pending .icon, .skipped .icon { color: var(--faint); }
  .name { flex: 1; min-width: 0; }
  .note { display: block; margin-top: 1px; font-size: 13px; color: var(--muted); }
  .failed .note { color: var(--bad); }
  .label { margin: 16px 0 0; font-size: 12px; font-weight: 500; color: var(--muted); }
  ul.files { margin-top: 6px; }
  ul.files li { padding: 0; }
  ul.files a { display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 8px; margin: 0 -8px; border-radius: var(--radius);
    color: inherit; text-decoration: none; min-width: 0; }
  ul.files a:hover, ul.files a:focus-visible { background: var(--hover); outline: none; }
  ul.files .icon { margin: 0; color: var(--muted); }
  .file { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .open { font-size: 13px; color: var(--muted); }
  .more { padding: 4px 0 0; font-size: 13px; color: var(--muted); }
  .clips { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; margin: 8px 0 0; padding: 0; }
  .clips li { display: block; padding: 0; min-width: 0; }
  .clips video { display: block; width: 100%; aspect-ratio: 9 / 16; object-fit: contain; background: #000; border-radius: var(--radius); }
  .clips.wide video { aspect-ratio: 16 / 9; }
  .clips a { display: block; margin-top: 4px; font-size: 12px; color: var(--muted); text-decoration: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .clips a:hover, .clips a:focus-visible { color: var(--text); }
  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 16px; }
  .button { display: inline-flex; align-items: center; height: 30px; padding: 0 12px; border: 0; border-radius: var(--radius); font: 500 13px/1 var(--font);
    color: var(--text); background: var(--hover); text-decoration: none; cursor: pointer; }
  .button:hover, .button:focus-visible { background: var(--track); outline: none; }
  .button.primary { color: #fff; background: var(--accent); }
  .button.primary:hover, .button.primary:focus-visible { filter: brightness(1.08); }
  .button:disabled { opacity: .55; cursor: default; }
  .said { font-size: 13px; color: var(--muted); }
  .said.bad { color: var(--bad); }
  .approval + .approval { margin-top: 22px; }
  [hidden] { display: none !important; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .running .icon { animation: none; } .bar span { transition: none; } }
</style>
</head>
<body>
<div id="run">
<h1 id="title">Run</h1>
<div class="meta"><span id="status" class="status">Starting</span><span id="detail"></span></div>
<div class="bar" id="bar" hidden><span></span></div>
<ol id="steps"></ol>
<p class="label" id="files-label" hidden>Finished files</p>
<div id="files" hidden></div>
<div id="review" hidden></div>
<div class="actions" id="footer" hidden><a id="open" class="button" href="#" target="_blank" rel="noopener">Open in takewon</a></div>
</div>
<div id="list" hidden></div>
<script>
(function () {
  var nextId = 1, pending = {}, runId = null, timer = null, seenAt = Date.now(), clock = null, last = null;
  var WORDS = { running: "Running", waiting: "Waiting for an approval", done: "Done", failed: "Failed", cancelled: "Cancelled" };
  var ICONS = {
    done: '<circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M5 8.2l2 2 4-4.4" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
    running: '<circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="1.6"/><path d="M8 1.8a6.2 6.2 0 0 1 6.2 6.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    pending: '<circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="2.4 2.4"/>',
    waiting: '<circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M6.3 5.2v5.6M9.7 5.2v5.6" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>',
    failed: '<circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>',
    file: '<rect x="2.5" y="3" width="11" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M7 6.2v3.6l3-1.8z" fill="currentColor"/>'
  };
  ICONS.skipped = ICONS.pending; ICONS.cancelled = ICONS.failed; ICONS.waiting_approval = ICONS.waiting;
  function send(message) { window.parent.postMessage(message, "*"); }
  function request(method, params) {
    var id = nextId++;
    send({ jsonrpc: "2.0", id: id, method: method, params: params || {} });
    return new Promise(function (resolve, reject) { pending[id] = { resolve: resolve, reject: reject }; });
  }
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var node = document.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; }
  function icon(kind) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16"); svg.setAttribute("class", "icon"); svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = ICONS[kind] || ICONS.pending;
    return svg;
  }
  function size() { send({ jsonrpc: "2.0", method: "ui/notifications/size-changed", params: { height: Math.ceil(document.documentElement.getBoundingClientRect().height) } }); }
  function took(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    return s < 60 ? s + "s" : s < 3600 ? Math.floor(s / 60) + "m " + (s % 60) + "s" : Math.floor(s / 3600) + "h " + Math.floor((s % 3600) / 60) + "m";
  }
  function fileName(url) {
    var name = String(url).split("?")[0].split("#")[0].split("/").pop() || String(url);
    try { return decodeURIComponent(name); } catch (e) { return name; }
  }
  function link(node, url) {
    node.href = url;
    node.onclick = function (event) {
      event.preventDefault();
      request("ui/open-link", { url: url }).catch(function () { window.open(url, "_blank", "noopener"); });
    };
  }
  function fileRow(url) {
    var item = el("li"), a = el("a");
    a.appendChild(icon("file"));
    a.appendChild(el("span", "file", fileName(url)));
    a.appendChild(el("span", "open", "Open"));
    link(a, url);
    item.appendChild(a);
    return item;
  }
  var VIDEO = /\\.(mp4|m4v|mov|webm)$/i;
  function isVideo(url) { return VIDEO.test(String(url).split("?")[0].split("#")[0]); }
  // Videos play right here, when the chat lets the page load them from the team's storage;
  // other files, and any video the chat will not load, are a row that opens it.
  function fileList(urls, most, moreText) {
    var box = el("div"), shown = urls.slice(0, most);
    var clips = el("ul", "clips"), rows = el("ul", "files");
    shown.forEach(function (url) {
      if (!isVideo(url)) { rows.appendChild(fileRow(url)); return; }
      var item = el("li"), video = el("video"), a = el("a", null, fileName(url));
      video.controls = true; video.preload = "metadata"; video.playsInline = true; video.src = url;
      video.setAttribute("aria-label", fileName(url));
      video.addEventListener("loadedmetadata", function () {
        if (video.videoWidth > video.videoHeight) clips.classList.add("wide");
        size();
      });
      video.addEventListener("error", function () {
        item.remove();
        rows.appendChild(fileRow(url));
        if (!clips.childNodes.length) clips.remove();
        size();
      });
      link(a, url);
      item.appendChild(video); item.appendChild(a);
      clips.appendChild(item);
    });
    if (clips.childNodes.length) box.appendChild(clips);
    box.appendChild(rows);
    if (urls.length > most) rows.appendChild(el("li", "more", "And " + (urls.length - most) + " more " + moreText));
    return box;
  }
  function who(approval) {
    var asked = approval.asked;
    return typeof asked === "string" ? asked : asked.join(" or ");
  }
  function waitingNote(approval) {
    if (!approval) return "Waiting for someone to approve it";
    return approval.you_may_decide ? "Waiting for your decision" : "Waiting for " + who(approval) + " to decide";
  }
  // Approve and Send back, for the person who may decide. After a decision, done() runs.
  function decideButtons(approval, done) {
    var row = el("div", "actions");
    var yes = el("button", "button primary", "Approve"), no = el("button", "button", "Send back");
    yes.type = no.type = "button";
    var said = el("span", "said");
    function decide(decision) {
      yes.disabled = no.disabled = true;
      said.className = "said"; said.textContent = "";
      // The button is the person's decision, so no form follows it (reason is sent empty).
      request("tools/call", { name: "decide_approval", arguments: { approval_id: approval.approval_id, decision: decision, reason: "" } })
        .then(function (result) {
          if (result && result.resultType && result.resultType !== "complete") throw new Error("Decide in takewon instead.");
          if (result && result.isError) throw new Error(result.content && result.content[0] ? result.content[0].text : "That did not work.");
          done(decision);
        })
        .catch(function (error) {
          yes.disabled = no.disabled = false;
          said.className = "said bad";
          said.textContent = (error && (error.message || error.text)) || "That did not work. Try again.";
          size();
        });
    }
    yes.onclick = function () { decide("approve"); };
    no.onclick = function () { decide("send_back"); };
    row.appendChild(yes); row.appendChild(no); row.appendChild(said);
    return row;
  }
  function live(run) { return run.status === "running" || run.status === "waiting"; }
  function detail(run) {
    var steps = run.steps || [];
    var done = steps.filter(function (s) { return s.status === "done" || s.status === "skipped"; }).length;
    var start = run.started_at ? Date.parse(run.started_at) : seenAt;
    var end = run.finished_at ? Date.parse(run.finished_at) : Date.now();
    var parts = [];
    if (run.status === "done") parts.push(steps.length + (steps.length === 1 ? " step" : " steps"));
    else if (live(run) && steps.length) parts.push("step " + Math.min(done + 1, steps.length) + " of " + steps.length);
    if (run.status !== "waiting") parts.push(took(end - start));
    return parts.length ? " · " + parts.join(" · ") : "";
  }
  function show(run) {
    if (!run || typeof run !== "object") return;
    if (Array.isArray(run.approvals)) return showList(run.approvals);
    last = run;
    if (run.run_id) runId = run.run_id;
    var steps = run.steps || [], approval = run.status === "waiting" ? run.approval : null;
    $("run").hidden = false; $("list").hidden = true;
    $("title").textContent = run.automation || "Run";
    var status = $("status");
    status.textContent = WORDS[run.status] || run.status || "";
    status.className = "status " + (run.status || "");
    $("detail").textContent = detail(run);

    var bar = $("bar");
    bar.hidden = !live(run);
    var finished = steps.filter(function (s) { return s.status === "done" || s.status === "skipped"; }).length;
    bar.firstChild.style.width = (steps.length ? Math.max(4, (finished / steps.length) * 100) : 4) + "%";

    // A finished run shows what it made; the steps only matter while it goes or when one fails.
    var list = $("steps");
    list.textContent = "";
    var rows = run.status === "done" ? [] : steps.length ? steps : live(run) ? [{ step: "Starting the first step", status: "running" }] : [];
    rows.forEach(function (step) {
      var item = el("li", step.status);
      item.appendChild(icon(step.status));
      var name = el("div", "name", step.step);
      var note = step.error || (step.status === "waiting_approval" ? waitingNote(approval) : step.status === "skipped" ? "Skipped" : "");
      if (note) name.appendChild(el("span", "note", note));
      item.appendChild(name);
      list.appendChild(item);
    });
    list.hidden = !rows.length;

    var urls = run.files || [];
    var files = $("files");
    files.replaceWith(Object.assign(fileList(urls, 6, "in takewon"), { id: "files", hidden: !urls.length }));
    $("files-label").hidden = !urls.length;

    // Waiting at an approval: the files to look at, and the decision for whoever may make it.
    var review = $("review");
    review.textContent = "";
    var deciding = !!(approval && approval.you_may_decide);
    if (approval) {
      if ((approval.files || []).length) {
        review.appendChild(el("p", "label", "To review"));
        review.appendChild(fileList(approval.files, 6, "in takewon"));
      }
      if (deciding) {
        review.appendChild(decideButtons(approval, function () { clearTimeout(timer); poll(); }));
      }
    }
    review.hidden = !review.childNodes.length;

    var open = $("open");
    $("footer").hidden = !run.address || deciding;
    if (run.address) {
      link(open, run.address);
      open.textContent = approval ? "Review in takewon" : "Open in takewon";
    }
    size();
    clearTimeout(timer); clearInterval(clock);
    if (runId && live(run)) {
      timer = setTimeout(poll, steps.length ? 4000 : 1500);
      clock = setInterval(function () { $("detail").textContent = detail(last); }, 1000);
    }
  }
  function showList(approvals) {
    clearTimeout(timer); clearInterval(clock);
    $("run").hidden = true;
    var box = $("list");
    box.hidden = false;
    box.textContent = "";
    var head = el("div");
    head.appendChild(el("h1", null, "Waiting for approval"));
    head.appendChild(el("div", "meta", approvals.length ? approvals.length + (approvals.length === 1 ? " run" : " runs") : "Nothing is waiting."));
    box.appendChild(head);
    approvals.forEach(function (approval) {
      var block = el("section", "approval");
      block.style.marginTop = "18px";
      block.appendChild(el("h2", null, approval.automation || "Run"));
      var mins = approval.waiting_since ? Math.max(1, Math.round((Date.now() - Date.parse(approval.waiting_since)) / 60000)) : 0;
      var since = !mins ? "" : mins < 60 ? mins + "m" : Math.floor(mins / 60) + "h " + (mins % 60) + "m";
      var meta = el("div", "meta");
      var status = el("span", "status waiting", approval.you_may_decide ? "Asks you" : "Asks " + who(approval));
      meta.appendChild(status);
      meta.appendChild(document.createTextNode(" · " + (approval.step || "Approval") + (since ? " · waiting " + since : "")));
      block.appendChild(meta);
      if ((approval.files || []).length) block.appendChild(fileList(approval.files, 3, "to look at in takewon"));
      if (approval.you_may_decide) {
        var buttons = decideButtons(approval, function (decision) {
          status.textContent = decision === "approve" ? "Approved" : "Sent back";
          status.className = "status " + (decision === "approve" ? "approved" : "sent");
          buttons.remove();
          size();
        });
        block.appendChild(buttons);
      } else if (approval.address) {
        var row = el("div", "actions"), a = el("a", "button", "Open in takewon");
        link(a, approval.address);
        row.appendChild(a);
        block.appendChild(row);
      }
      box.appendChild(block);
    });
    size();
  }
  function fromResult(result) {
    if (!result) return null;
    if (result.structuredContent) return result.structuredContent;
    try { return JSON.parse(result.content[0].text); } catch (e) { return null; }
  }
  function poll() {
    request("tools/call", { name: "check_run", arguments: { run_id: runId } })
      .then(function (result) { var run = fromResult(result); if (run) { run.address = run.address || (last && last.address); } show(run); })
      .catch(function () { timer = setTimeout(poll, 10000); });
  }
  function theme(context) {
    if (!context) return;
    if (context.theme) document.documentElement.setAttribute("data-theme", context.theme);
    var vars = context.styles && context.styles.variables;
    if (vars) Object.keys(vars).forEach(function (key) { if (/^--[A-Za-z0-9_-]+$/.test(key) && vars[key]) document.documentElement.style.setProperty(key, String(vars[key])); });
  }
  window.addEventListener("message", function (event) {
    var message = event.data;
    if (!message || message.jsonrpc !== "2.0") return;
    if (message.id != null && pending[message.id] && !message.method) {
      var waiting = pending[message.id]; delete pending[message.id];
      if (message.error) waiting.reject(message.error); else waiting.resolve(message.result);
      return;
    }
    if (message.method === "ui/notifications/tool-result") show(fromResult(message.params));
    if (message.method === "ui/notifications/host-context-changed") theme(message.params);
    if (message.method === "ui/resource-teardown" && message.id != null) {
      clearTimeout(timer); clearInterval(clock);
      send({ jsonrpc: "2.0", id: message.id, result: {} });
    }
  });
  request("ui/initialize", {
    appInfo: { name: "Run progress", version: "1.2.0" },
    appCapabilities: {},
    protocolVersion: "2026-01-26"
  }).then(function (result) {
    theme(result && result.hostContext);
    send({ jsonrpc: "2.0", method: "ui/notifications/initialized", params: {} });
    size();
  });
})();
</script>
</body>
</html>
`;

export const APPS: McpResource[] = [
  {
    uri: RUN_APP_URI,
    name: "run.html",
    title: "Run progress",
    description: "A run's steps as they go.",
    mimeType: APP_MIME_TYPE,
    text: RUN_APP_HTML,
    _meta: { ui: { csp: {}, prefersBorder: true } },
  },
];
