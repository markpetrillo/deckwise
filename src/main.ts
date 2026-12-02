
import "./style.css";
import "./dark.css";
import {
  STACK,
  isSequence,
  sequenceNeighbor,
  sequenceResult,
  type SequenceDirection,
  cardName,
  emptyData,
  choices,
  choose,
  updateAttempt,
  independent,
  timingEligible,
  recentlyExposed,
  mappingModel,
  mixedDirection,
  RANKS,
  SUITS,
  formatOf,
  formatName,
  type AnswerFormat,
  deleteSession,
  restoreSession,
  summary,
  validate,
  key,
  type Data,
  type Direction,
  type Mode,
  type Attempt,
  type Session,
  type FocusMapping,
  type FocusPlan,
  sessionTarget,
} from "./core";
import { emptyRecallInput, editRecallInput, recallPosition, recallDisplay, type RecallInput, type RecallAction } from "./recall";
import { cardImage, numberCard } from "./cards";
import {UI_STORE, loadUiState, type UiState, type QuestionState, type View, type ReportFilter} from "./ui-state";
import {weakestMappings,weakestDrillOrder,focusPrompt,drillSummary,recheckOutcome} from "./focus";
import {rechecks,benchmarkMappings,confusionPairs,benchmarkResult} from "./learning";
import {learningGuide} from "./learning-guide";
import {practiceRecommendation,type Recommendation} from "./guidance";
import { uiIcon } from "./icons";
import { progressTrend, directionComparison, reportEvidence, cardRanking, mappingInsights, automaticCoverage, type CardSort, sequenceRuns } from "./reporting";
const app = document.querySelector<HTMLDivElement>("#app")!;
const STORE = "deckwise.v1";
let storageProblem = "";
let recoveryRaw: string | null = null;
let storageConflict = false;
let data: Data = emptyData();
try {
  const saved = localStorage.getItem(STORE);
  recoveryRaw = saved;
  if (saved) data = validate(JSON.parse(saved));
  recoveryRaw = null;
} catch {
  storageProblem =
    "Saved progress could not be loaded. Export a backup to preserve it. New practice is disabled to protect it.";
}
const restoredUi = loadUiState(data,[() => sessionStorage.getItem(UI_STORE),() => localStorage.getItem(UI_STORE)]);
let view: View = restoredUi.view,
  deckIndex = restoredUi.deckIndex,
  filter: string = restoredUi.filter,
  period: "7" | "30" | "all" = data.settings.statsPeriod ?? "7",
  historyLimit = restoredUi.historyLimit;
let cardSort: CardSort = restoredUi.cardSort;
let trendPeriod=restoredUi.trendPeriod;
let focusBothDirections=restoredUi.focusBothDirections;
let exercisesExpanded=restoredUi.exercisesExpanded;
let displayedSuggestion:Recommendation|null=null;
let reportFormat: AnswerFormat | "all" = restoredUi.reportFormat;
let sequenceReportFormat: AnswerFormat | "all" = restoredUi.sequenceReportFormat;
let positionFilter = restoredUi.positionFilter, sequenceFilter = restoredUi.sequenceFilter;
const reportAnswerFormat = () => filter.startsWith("sequence") ? sequenceReportFormat : reportFormat;
let deckMode = restoredUi.deckMode;
let practiceType=restoredUi.practiceType,cardsExpanded=restoredUi.cardsExpanded,historyExpanded=restoredUi.historyExpanded;
let sequenceDirection = restoredUi.sequenceDirection;
let sequenceStart = restoredUi.sequenceStart;
let sequenceSource = 1;
let active: Session | null = null,
  sessionElapsed = 0,
  lastTick = performance.now(),
  paused = false;
let q: QuestionState | null = null;
let recent: number[] = [],
  lastExposure = new Map<number, number>();
// Preserve the one-minute guard across reloads using already saved evidence.
for (const a of data.attempts) {
  if (Date.now()-a.at >= 60000) continue;
  for (const p of [a.position,...(a.hint ? [a.position-1,a.position+1] : [])])
    if (p >= 1 && p <= 52) lastExposure.set(p,Math.max(lastExposure.get(p) ?? 0,a.at));
}
let galleryObserver: ResizeObserver | null = null;
let deckExposureObserver:IntersectionObserver|null=null;
let installPrompt: any = null;
const esc = (value: unknown) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const modeName = (mode: Mode) =>
  mode === "sequence-forward" ? "Next card →" : mode === "sequence-backward" ? "← Previous card" : mode === "card-number"
    ? "Card → number"
    : mode === "number-card"
      ? "Number → card"
      : "Mixed directions";
const fmtTime = (ms: number | null) =>
  ms === null ? "—" : `${(ms / 1000).toFixed(1)}s`;
const fmtDate = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const runTime = (ms: number | null) => ms === null ? "—" : `${Math.floor(ms / 60000)}:${(ms / 1000 % 60).toFixed(1).padStart(4, "0")}`;
const timer = (ms: number) =>
  `${Math.floor(Math.max(0, ms) / 60000)}:${String(Math.floor(Math.max(0, ms) / 1000) % 60).padStart(2, "0")}`;
function save() {
  if (storageConflict) return false;
  try {
    localStorage.setItem(STORE, JSON.stringify(data));
    return true;
  } catch {
    storageProblem =
      "Progress could not be saved on this device. Export a backup now; keep this page open.";
    return false;
  }
}
// Only a checkpoint that agrees with saved history can resume; all other
// abandoned sessions retain the previous end-at-last-recorded-answer behavior.
if (restoredUi.resume && !storageProblem) {
  const resume = restoredUi.resume;
  active = data.sessions.find(s => s.id === resume.sessionId)!;
  q = resume.question;
  if (q.firstCorrect === null) q.interrupted = true;
  sessionElapsed = resume.elapsed;
  sequenceSource = resume.source;
  recent = resume.recent;
  for (const [p,at] of resume.exposures) lastExposure.set(p,Math.max(lastExposure.get(p) ?? 0,at));
  practiceType=isSequence(active.mode)?"sequence":"position";
  paused = true;
}
for (const s of data.sessions)
  if (s.endedAt === null && s.id !== active?.id)
    s.endedAt = data.attempts.filter(a => a.sessionId === s.id).at(-1)?.at ?? s.startedAt;

function saveUi() {
  if (filter.startsWith("sequence")) sequenceFilter = filter as typeof sequenceFilter;
  else positionFilter = filter as typeof positionFilter;
  const state: UiState = {version:1,view,deckMode,deckIndex,filter:filter as ReportFilter,
    positionFilter,sequenceFilter,sequenceDirection,sequenceStart,reportFormat,sequenceReportFormat,
    cardSort,trendPeriod,focusBothDirections,exercisesExpanded,historyLimit,practiceType,cardsExpanded,historyExpanded,scrollY:Math.max(0,window.scrollY || 0),
    ...(active && q && !storageConflict && !storageProblem ? {resume:{sessionId:active.id,elapsed:sessionElapsed,
      question:q,source:sequenceSource,recent:recent.slice(-10000),exposures:[...lastExposure],savedAt:Date.now()}} : {})};
  // The active question belongs to this tab; only ordinary UI preferences are
  // shared when reopening the app. Storage failures cannot block practice.
  try {sessionStorage.setItem(UI_STORE,JSON.stringify(state));} catch {}
  try {localStorage.setItem(UI_STORE,JSON.stringify({...state,resume:undefined}));} catch {}
}
function checkpointBeforeLeave() {
  tick();
  if (active && q && q.firstCorrect === null) q.interrupted = true;
  saveUi();
}
window.addEventListener("pagehide",checkpointBeforeLeave);
window.addEventListener("beforeunload",checkpointBeforeLeave);

function chrome(body: string) {
  if(active && view!=="practice"){
    const label=active.benchmark?"Benchmark":active.focus?.kind==="recheck"?"Recheck":active.focus?"Drill":active.runTarget?"Sequence run":"Practice";
    body=`<aside class="paused-session"><span>${label} paused</span><button class="secondary" data-action="resume-session" ${storageConflict?"disabled":""}>Resume session</button></aside>`+body;
  }
  app.innerHTML = `<div class="shell"><header class="header"><a href="#" class="brand" data-action="home"><img class="brand-mark" src="/brand-mark.svg" alt="" width="28" height="40"/>deckwise<span class="brand-dot">.</span></a></header>${storageProblem ? `<div class="warning" role="alert">${esc(storageProblem)} <button data-action="export">Export backup</button></div>` : ""}<main>${body}</main><nav class="nav" aria-label="Main navigation">${[
    ["practice", "Practice"],
    ["progress", "Progress"],
    ["deck", "Deck"],
    ["settings", "Settings"],
  ]
    .map(
      ([id, label]) =>
        `<button data-view="${id}" class="${view === id ? "active" : ""}" ${view === id ? 'aria-current="page"' : ""}>${uiIcon(id)}${label}</button>`,
    )
    .join("")}</nav></div>`;
  bind();
}
function render() {
  galleryObserver?.disconnect();
  galleryObserver = null;
  deckExposureObserver?.disconnect();deckExposureObserver=null;
  if (view === "practice") practice();
  else if (view === "deck") deck();
  else if (view === "progress") {
    progress();
    if(active)observeBrowsingExposure();
  }
  else settings();
  saveUi();
}
function selector(options: readonly (readonly [string,string])[], value:string, attribute:string, label:string) {
  return `<div class="segmented selector columns-${options.length}" role="group" aria-label="${label}">${options.map(([id,text])=>`<button data-${attribute}="${id}" aria-pressed="${value===id}" class="${value===id?"selected":""}">${text}</button>`).join("")}</div>`;
}
function practiceMode():Mode{return practiceType==="sequence"?sequenceDirection:data.settings.mode;}
function practiceFormat():AnswerFormat{return practiceType==="sequence"?data.settings.sequenceAnswerFormat??"multiple-choice":formatOf(data.settings);}
function startSuggestedPractice() {
 const r=displayedSuggestion;
 if(!r || active || storageProblem)return;
 if(r.kind==="recheck"){
  const check=rechecks(data).find(c=>c.sourceId===r.sourceId&&c.stage===r.stage&&c.ready);
  if(check)startPlannedFocus(check.mappings,check.format,{kind:"recheck",passes:1,sourceSessionId:check.sourceId,recheckStage:check.stage});
  else render();
 }else if(r.kind==="weakest"||r.kind==="confusion")startPlannedFocus(r.mappings!,r.format,{kind:r.kind});
 else if(r.kind==="benchmark")start(r.mode,1,undefined,r.format,undefined,benchmarkMappings(r.mode));
 else if(r.kind==="sequence")startSequence(r.mode as SequenceDirection);
 else start(r.mode,1,undefined,r.format);
}
function practiceSetup() {
 const sequence=practiceType==="sequence",mode=practiceMode(),format=practiceFormat();
 const suggestion=practiceRecommendation(data,mode,format);
 displayedSuggestion=suggestion;
 const matches=suggestion.kind===(sequence?"sequence":"practice") && suggestion.mode===mode && suggestion.format===format;
 const family=selector([["position","Position practice"],["sequence","Sequence quiz"]],practiceType,"practice-type","Quiz type");
 const controls=sequence
   ? selector([["sequence-forward","Forward"],["sequence-backward","Backward"]],sequenceDirection,"sequence-direction","Sequence direction")
     +formatToggle(format,"sequence")
     +selector([["beginning","From "+(sequenceDirection==="sequence-forward"?"first card":"last card")],["random","Random start"]],sequenceStart,"sequence-start","Starting position")
   : selector([["mixed","Mixed"],["card-number","Card → number"],["number-card","Number → card"]],mode,"mode","Practice direction")
     +formatToggle(format,"practice")
     +selector([["1","1 min"],["3","3 min"],["5","5 min"],["10","10 min"]],String(data.settings.minutes),"minutes","Session length");
 const ordinaryLabel=sequence?"Start 52-card run":`Start ${data.settings.minutes}-minute session`;
 const ordinaryAction=sequence?"start-sequence":"start";
 const runButton=(action:string,label:string,primary:boolean)=>`<button class="${primary?"primary":"secondary"} start" data-action="${action}" ${storageProblem?"disabled":""}>${esc(label)}</button>`;
 const due=sequence?0:STACK.reduce((count,_,i)=>count+(["card-number","number-card"] as const).filter(dir=>(mode==="mixed"||dir===mode)&&(data.memory[key(i+1,dir,format)]?.due??Infinity)<=Date.now()).length,0);
 const dueNote=due?`<span class="quiet-count">${due} due</span>`:"";
 const recommendedLabel=suggestion.kind==="practice"?`Start ${data.settings.minutes}-minute session`:suggestion.button;
 const suggested=`<section class="suggested-practice selection-panel" aria-label="Suggested next">
   <h2>Suggested next</h2><strong>${esc(suggestion.title)}</strong><p>${esc(suggestion.reason)}</p>
   ${matches?controls:`<small>${modeName(suggestion.mode)} · ${formatName(suggestion.format)}</small>`}
   ${matches?runButton(ordinaryAction,ordinaryLabel,true)+dueNote:runButton("start-suggestion",recommendedLabel,true)}
 </section>`;
 const manual=matches?"":`<section class="selection-panel practice-home"><h2 class="exercise-heading">${sequence?"Sequence run":"Adaptive practice"}</h2>${controls}${runButton(ordinaryAction,ordinaryLabel,false)}${dueNote}</section>`;
 const benchmark=sequence?"":`<section class="selection-panel benchmark-panel"><h2 class="exercise-heading">Benchmark</h2><p>Every card once ${mode==="mixed"?"in each direction":"in the selected direction"}, with no adaptive repeats or time limit.</p><button class="secondary benchmark-start" data-action="start-benchmark" ${storageProblem?"disabled":""}>Benchmark · ${mode==="mixed"?104:52} prompts</button><details><summary>How it works</summary><p>Mixed checks all 104 card/direction mappings. A card’s opposite direction appears 52 prompts later. Normal first-answer, hint and reveal rules apply. Compare completed benchmarks in Progress using the same direction and answer format.</p></details></section>`;
 chrome(`<section class="selection-panel">${family}</section>${suggested}<details id="exercise-options" data-disclosure="exercises" class="exercise-options" ${exercisesExpanded?"open":""}><summary>Choose another exercise</summary>${manual}${needsWork()}${practiceRechecks()}${benchmark}</details>`);
}
function practice() {
  if(!active){practiceSetup();return;}
  if (!q) return;
  const stats = summary(
    data.attempts.filter((a) => a.sessionId === active!.id),
  );
  const result = q.done
    ? q.revealed
      ? "Answer revealed"
      : q.wrong
        ? "Corrected"
        : q.hint
          ? "Correct with a hint"
          : "Correct"
    : q.wrong
      ? q.lastIncorrect ? `Incorrect: ${esc(q.lastIncorrect)}. Try again.` : "Incorrect. Try again."
      : q.direction === "card-number"
        ? ""
        : "";
  chrome(
    `<section class="session-top ${q.answerFormat === "direct-recall" ? "direct-session" : ""}"><div><span class="eyebrow">${isSequence(q.direction) && !active.focus && sequenceSource === 0 ? sequenceStart === "random" ? `Choose position ${q.position}` : q.direction === "sequence-forward" ? "Choose the first card" : "Choose the last card" : modeName(q.direction)}</span>${active.benchmark?`<span class="sequence-position">Benchmark · ${stats.total-(data.attempts.some(a=>a.id===q!.id)?1:0)+1}/${active.benchmark.mappings.length} · ${formatName(q.answerFormat)}</span>`:active.focus?`<span class="sequence-position">${active.focus.kind==="recheck"?"Recheck":"Drill"} ${active.focus.mappings.length} · ${stats.total-(data.attempts.some(a=>a.id===q!.id)?1:0)+1}/${active.focus.target} · ${formatName(q.answerFormat)}</span>`:isSequence(q.direction) ? `<span class="sequence-position">${stats.total - (data.attempts.some(a => a.id === q!.id) ? 1 : 0) + 1} / 52 · ${formatName(q.answerFormat)}</span>` : `<span class="answer-format-label">${formatName(q.answerFormat)}</span>`}</div><div class="session-controls"><button class="session-timer" data-action="pause" aria-label="${paused ? "Resume" : "Pause"} practice"><span id="remaining">${(sessionTarget(active)!==undefined) ? runTime(sessionElapsed) : timer(active.duration - sessionElapsed)}</span><span>${paused ? "▶ Resume" : "Ⅱ Pause"}</span></button><button class="text-button end-session" data-action="finish">End session</button></div></section><div class="session-progress"><span id="session-bar" style="width:${(sessionTarget(active)!==undefined) ? data.attempts.filter(a => a.sessionId === active!.id && (a.id !== q?.id || q.done)).length / sessionTarget(active)! * 100 : Math.min(100, (sessionElapsed / active.duration) * 100)}%"></span></div><div class="question-stage ${paused ? "paused" : ""} ${q.answerFormat === "direct-recall" ? "direct-stage" : ""} ${isSequence(q.direction) ? "sequence-stage" : ""}">${questionPrompt()}</div><div class="feedback ${q.done ? "positive" : q.wrong ? "negative" : ""}" role="status" aria-live="polite">${paused ? "Paused" : result}</div>${answerControls()}<div class="practice-actions">${q.done ? q.revealed ? `<button class="primary next" data-action="next" ${paused ? "disabled" : ""}>Next card <span>→</span></button>` : `<span class="next-status">${paused ? "Resume to continue" : "Next card…"}</span>` : `${isSequence(q.direction) ? "" : `<button class="text-button" data-action="hint" ${paused ? "disabled" : ""}>☼ Neighbor hint</button>`}<button class="text-button reveal-button" aria-haspopup="dialog" data-action="reveal" ${paused ? "disabled" : ""}>Reveal answer…</button>`}</div>${q.hint && !q.done ? `<div class="hint-panel">${q.position > 1 ? `<div><span>Before</span>${cardImage(q.position - 1)}</div>` : "<span>Top of deck</span>"}${q.position < 52 ? `<div><span>After</span>${cardImage(q.position + 1)}</div>` : "<span>Bottom of deck</span>"}</div>` : ""}<div class="session-bottom"><span>${stats.total} answered · ${active.focus?(stats.total?drillSummary(data.attempts.filter(a=>a.sessionId===active!.id)).practice.accuracy.toFixed(0)+"%":"—")+" first try":isSequence(q.direction) ? sequenceResult(active, data.attempts).accuracy.toFixed(0) + "% first try" : (stats.eligibleTotal ? stats.accuracy.toFixed(0) + "%" : "—") + " independent"}</span></div>`,
  );
}
function questionPrompt() {
  if (!q) return "";
  if (isSequence(q.direction)) {
    // Only completed earlier questions in this run provide context. Current
    // wrong/revealed answers must not move the sequence or reveal the target.
    const opposite=q.direction==="sequence-forward"?"sequence-backward":"sequence-forward";
    const one=sequenceNeighbor(q.position,opposite),two=sequenceNeighbor(one,opposite);
    const previous = active!.focus?[{position:two},{position:one}]:data.attempts.filter(a => a.sessionId === active!.id && a.id !== q!.id).slice(-2);
    const slots = [...Array(2-previous.length).fill(null), ...previous];
    return `<div class="sequence-prompt" role="group" aria-label="Previous two cards and target position">${slots.map(a => a ? `<div class="sequence-card sequence-context" data-context-position="${a.position}" role="group" aria-label="Position ${a.position}">${cardImage(a.position)}</div>` : '<div class="sequence-card sequence-placeholder" aria-hidden="true"></div>').join("")}<div class="prompt-card sequence-card sequence-target">${numberCard(q.position)}</div></div>`;
  }
  return `<div class="prompt-card">${q.direction === "card-number" ? cardImage(q.position) : numberCard(q.position)}</div>`;
}

function formatToggle(format: AnswerFormat | "all", context: "practice" | "sequence" | "report") {
  const options: [AnswerFormat | "all",string][] = [["direct-recall","Direct recall"],["multiple-choice","Multiple choice"]];
  if (context === "report") options.push(["all","All formats"]);
  return `<div class="format-selector"><div class="segmented format-toggle" role="group" aria-label="Answer format">${options.map(([id,label]) => `<button data-${context}-format="${id}" aria-pressed="${format === id}" class="${format === id ? "selected" : ""}">${label}</button>`).join("")}</div></div>`;
}
function answerControls() {
  if (!q) return "";
  if (q.answerFormat === "multiple-choice") return `<div class="answers" aria-label="Answer choices">${q.options.map((p, i) => `<button class="answer ${q!.selected.includes(p) && p !== q!.position ? "wrong" : ""} ${q!.done && p === q!.position ? "correct" : ""}" data-answer="${p}" aria-label="${q!.direction === "card-number" ? `Position ${p}` : cardName(p)}" ${paused || q!.done || q!.selected.includes(p) ? "disabled" : ""}>${q!.direction === "card-number" ? numberCard(p) : cardImage(p)}<span class="key-label">${i + 1}</span></button>`).join("")}</div>`;
  return `<section class="recall-controls" aria-label="Direct recall answer">${directAnswerContent()}</section>`;
}
function directAnswerContent() {
  if (!q) return "";
  const disabled = paused || q.done ? "disabled" : "";
  const position = recallPosition(q.direction,q.input);
  const ready = !paused && !q.done && position !== null && !q.selected.includes(position);
  const rankNames: Record<string,string> = {A:"Ace",T:"Ten",J:"Jack",Q:"Queen",K:"King"};
  const suits: Record<string,string> = {C:"♣",D:"♦",H:"♥",S:"♠"};
  const controls = q.direction === "card-number"
    ? `<div class="digit-grid" role="group" aria-label="Position digits">${"1234567890".split("").map(d => `<button class="recall-tile digit-tile" data-digit="${d}" aria-label="Digit ${d}" ${disabled}>${d}</button>`).join("")}</div><div class="recall-edit"><button data-action="recall-backspace" aria-label="Delete last digit" ${disabled || (!q.input.digits ? "disabled" : "")}>⌫</button><button data-action="recall-clear" ${disabled}>Clear</button></div>`
    : `<div class="rank-grid" role="group" aria-label="Card rank">${RANKS.split("").map(rank => `<button class="recall-tile ${q!.input.rank === rank ? "selected" : ""}" data-rank="${rank}" aria-label="${rankNames[rank] ?? "Rank "+rank}" aria-pressed="${q!.input.rank === rank}" ${disabled}>${rank === "T" ? "10" : rank}</button>`).join("")}</div><div class="suit-grid" role="group" aria-label="Card suit">${Object.keys(SUITS).map(suit => `<button class="recall-tile suit-tile ${suit === "D" || suit === "H" ? "red-suit" : ""} ${q!.input.suit === suit ? "selected" : ""}" data-suit="${suit}" aria-label="${SUITS[suit]}, submit answer" aria-pressed="${q!.input.suit === suit}" ${disabled || (!q!.input.rank || q!.selected.includes(recallPosition(q!.direction,{...q!.input,suit}) ?? 0) ? "disabled" : "")}>${suits[suit]}</button>`).join("")}</div>`;
  const display = q.done ? q.direction === "card-number" ? String(q.position).padStart(2,"0") : cardName(q.position) : recallDisplay(q.direction,q.input);
  return `<div class="recall-entry" aria-live="polite"><span>${q.done ? "Answer" : "Your answer"}</span><strong>${display}</strong></div>${controls}${q.direction === "card-number" ? `<button class="primary recall-submit" data-action="recall-submit" ${ready ? "" : "disabled"}>Check answer</button>` : ""}<p class="recall-help">${q.done ? "" : position !== null && q.selected.includes(position) ? "Already tried. Change your answer." : q.direction === "card-number" ? "" : ""}</p>`;
}
function changeRecallInput(action: RecallAction) {
  if (!q || q.answerFormat !== "direct-recall" || paused || q.done || storageConflict) return;
  tick();
  if (paused || !q) return;
  const input = editRecallInput(q.input,action);
  if (action.type === "suit") {
    const position = recallPosition(q.direction,input);
    if (position === null || q.selected.includes(position)) return;
  }
  q.input = input;
  if (action.type === "suit") {submitRecall(); return;}
  const panel = document.querySelector<HTMLElement>(".recall-controls");
  if (panel) {panel.innerHTML = directAnswerContent(); bind(panel);}
  else render();
  saveUi();
  const selector = action.type === "digit" || action.type === "rank" ? `[data-${action.type}="${CSS.escape(action.value)}"]` : `[data-action="recall-${action.type}"]`;
  document.querySelector<HTMLButtonElement>(selector)?.focus({preventScroll:true});
}
function submitRecall() {
  if (!q || q.answerFormat !== "direct-recall") return;
  const position = recallPosition(q.direction,q.input);
  if (position !== null) answer(position);
}

function newQuestion() {
 if(!active)return;
 const answered=data.attempts.filter(a=>a.sessionId===active!.id).length;
 if(q?.done&&sessionTarget(active)!==undefined&&answered>=sessionTarget(active)!){finish(true);return;}
 if(isSequence(active.mode)&&q)sequenceSource=q.position;
 const focused=active.focus?focusPrompt(active.focus,answered):active.benchmark?.mappings[answered];
 const direction:Direction=focused?.direction??(active.mode==="mixed"?mixedDirection(data.attempts.filter(a=>a.sessionId===active!.id)):active.mode);
 const position=focused?.position??(isSequence(direction)?sequenceSource===0?active!.startPosition!:sequenceNeighbor(sequenceSource,direction as SequenceDirection):choose(data,direction,recent,Date.now(),Math.random,formatOf(active!)));
 if(focused&&isSequence(direction)){
  const opposite=direction==="sequence-forward"?"sequence-backward":"sequence-forward";
  const previous=sequenceNeighbor(position,opposite),before=sequenceNeighbor(previous,opposite);
  lastExposure.set(previous,Date.now());lastExposure.set(before,Date.now());
 }
  const exposed = recentlyExposed(position,lastExposure);
  recent.push(position);
  q = {
    id: crypto.randomUUID(),
    answerFormat: formatOf(active!),
    input: emptyRecallInput(),
    position,
    direction,
    options: formatOf(active!) === "multiple-choice" ? choices(position, direction) : [],
    elapsed: 0,
    wrong: 0,
    lastIncorrect: "",
    hint: false,
    revealed: false,
    interrupted: false,
    firstMs: null,
    firstCorrect: null,
    done: false,
    exposed,
    selected: [],
    submissions:[],
  };
  lastTick = performance.now();
  render();
}
function startSequence(direction=sequenceDirection) {
  if (active || storageProblem) return;
  const startPosition = sequenceStart === "random" ? 1 + Math.floor(Math.random() * 52) : direction === "sequence-forward" ? 1 : 52;
  sequenceSource = 0;
  start(direction, startPosition);
}
function start(mode: Mode = data.settings.mode, startPosition = 1, focus?:FocusMapping[], answerFormat?:AnswerFormat, details?:Pick<FocusPlan,"kind"|"passes"|"sourceSessionId"|"recheckStage">, benchmark?:FocusMapping[]) {
  if (active || storageProblem) return;
  window.scrollTo(0,0);
  view="practice";practiceType=isSequence(mode)?"sequence":"position";
  active = {
    id: crypto.randomUUID(),
    startedAt: Date.now(),
    endedAt: null,
    mode,
    answerFormat: answerFormat??(isSequence(mode) ? data.settings.sequenceAnswerFormat ?? "multiple-choice" : formatOf(data.settings)),
    duration: focus||benchmark||isSequence(mode) ? 0 : data.settings.minutes * 60000,
    ...(focus?{focus:{mappings:focus,target:focus.length*(details?.passes??3),elapsedMs:0,completed:false,...details,
      ...(details?.kind==="weakest"?{order:weakestDrillOrder(focus.length)}:{}),
      ...(details?.kind==="recheck"?{targetSeconds:data.settings.speedTarget}:{})}}:benchmark?{benchmark:{mappings:benchmark,elapsedMs:0,completed:false}}:isSequence(mode) ? {runTarget:52, startPosition, elapsedMs:0, completed:false} : {}),
  };
  data.sessions.push(active);
  sessionElapsed = 0;
  q = null;
  recent = [];
  paused = false;
  save();
  newQuestion();
}
function persistAttempt() {
  if (!q || !active || q.firstCorrect === null) return;
  if (active.runTarget) active.elapsedMs = sessionElapsed;
  if (active.focus) active.focus.elapsedMs = sessionElapsed;
  if (active.benchmark) active.benchmark.elapsedMs = sessionElapsed;
  const a: Attempt = {
    id: q.id,
    sessionId: active.id,
    answerFormat: q.answerFormat,
    position: q.position,
    direction: q.direction,
    at: Date.now(),
    firstCorrect: q.firstCorrect,
    wrong: q.wrong,
    hint: q.hint,
    revealed: q.revealed,
    elapsedMs: q.firstMs,
    interrupted: q.interrupted,
    recentExposure: q.exposed,
    ...(q.submissions!==undefined?{submissions:q.submissions.map(s=>({...s}))}:{}),
    finalResult: q.done ? q.revealed ? "revealed" : q.wrong ? "corrected" : "correct" : "unresolved",
    ...(q.done ? {finalElapsedMs:q.elapsed} : {}),
  };
  updateAttempt(data,a);
  save();
}
function answer(p: number) {
  if (storageConflict) return;
  if (!q || q.done || paused || q.selected.includes(p)) return;
  tick();
  if (paused || !q) return;
  q.selected.push(p);
  q.submissions?.push({position:p,at:Date.now(),elapsedMs:q.elapsed});
  if (q.firstCorrect === null) {
    q.firstCorrect = p === q.position;
    q.firstMs = q.elapsed;
  }
  if (p !== q.position) {
    q.wrong++;
    if (q.answerFormat === "direct-recall") {
      q.lastIncorrect = recallDisplay(q.direction,q.input);
      q.input = emptyRecallInput();
    }
  } else q.done = true;
  persistAttempt();
  if (q.done) {
    lastExposure.set(q.position, Date.now());
    newQuestion();
  } else render();
}
function confirmReveal() {
 if(storageConflict || !active || !q || paused || q.done)return;
 showDialog(`<h2>Reveal answer?</h2><p>This counts as a reveal${isSequence(q.direction)?" and adds a 5-second penalty":""}.</p><div class="dialog-actions"><button class="primary" data-action="close-dialog" autofocus>Keep trying</button><button class="secondary" data-confirm-reveal="${esc(q.id)}">Reveal answer</button></div>`);
}
function reveal() {
  if (!q || paused || q.done) return;
  tick();
  if (paused || !q) return;
  q.revealed = true;
  q.done = true;
  if (q.firstCorrect === null) {
    q.firstCorrect = false;
    q.firstMs = q.elapsed;
  }
  persistAttempt();
  lastExposure.set(q.position, Date.now());
  render();
}
function retentionFeedback(session:Session,attempts:Attempt[]) {
 const plan=session.focus!;
 const target=plan.targetSeconds??data.settings.speedTarget;
 const result=recheckOutcome(attempts,target);
 const stage=plan.recheckStage==="next-day"?"Next-day recheck":"30-minute recheck";
 const targetLabel=plan.targetSeconds===undefined?`your current ${target}s target`:`the ${target}s target`;
 const timing=result.timed?`${result.withinTarget} within ${targetLabel}.`:"No eligible recall times.";
 const recall=result.tested?`${result.recalled} of ${result.tested} recalled on the first try without help. ${timing}`
   :attempts.length?"All answered prompts were recently seen. Fresh recall is still unmeasured.":"No prompts answered.";
 const notes:string[]=[];
 if(result.tested && result.recent)notes.push(`${result.recent} recently seen ${result.recent===1?"answer":"answers"} excluded`);
 if(result.recalled>result.timed)notes.push(`${result.recalled-result.timed} ${result.recalled-result.timed===1?"recall":"recalls"} without eligible timing`);
 return `<section class="retention-feedback"><h3>${stage}</h3><p>${recall}</p>${notes.length?`<small>${notes.join(" · ")}</small>`:""}</section>`;
}
function drillResults(session:Session,attempts:Attempt[]) {
 const focus=session.focus!,{practice,independent}=drillSummary(attempts);
 const rounds=focus.passes??3;
 const recheck=focus.kind==="recheck";
 const title=recheck?focus.completed?"Recheck complete":"Recheck ended":focus.completed?"Drill complete":"Drill ended";
 const sequence=isSequence(session.mode);
 const lastMetric=sequence?runTime(focus.elapsedMs+attempts.reduce((n,a)=>n+a.wrong+(a.revealed?1:0),0)*5000):practice.hints;
 const metrics=`<div class="summary-grid">
   <div><strong>${practice.eligibleTotal?practice.accuracy.toFixed(0)+"%":"—"}</strong><span>First-try accuracy</span></div>
   <div><strong>${fmtTime(practice.medianMs)}</strong><span>Practice median</span></div>
   <div><strong>${practice.wrong}</strong><span>First misses</span></div>
   <div><strong>${lastMetric}</strong><span>${sequence?"Scored time":"Hints"}</span></div>
 </div><p class="drill-evidence">${independent.eligibleTotal} independent samples · ${independent.recent} recently seen</p>
 <p class="footnote">Practice results include repeats. First-try accuracy needs no hints or reveals. Timing excludes interruptions.</p>`;
 const feedback=recheck
   ? retentionFeedback(session,attempts)+`<details class="recheck-breakdown"><summary>All answers in this recheck</summary>${metrics}</details>`
   : metrics;
 return `<h2>${title}</h2><p class="drill-meta">${attempts.length}/${focus.target} answers · ${focus.mappings.length} ${focus.mappings.length===1?"mapping":"mappings"} · ${rounds} ${rounds===1?"round":"rounds"}<br/>${formatName(formatOf(session))} · ${runTime(focus.elapsedMs)}</p>${feedback}`;
}
function sessionNextActions(){return `<div class="dialog-actions"><button class="primary" data-action="summary-practice">Continue practice →</button><button class="secondary" data-action="summary-progress">View progress</button></div>`;}
function finish(completed = false) {
  if (!active) return;
  tick();
  const session = active;
  const id = active.id;
  filter = isSequence(active.mode) ? "sequence" : "all";
  if (isSequence(active.mode)) sequenceReportFormat = formatOf(active);
  else reportFormat = formatOf(active);
  active.endedAt = Date.now();
  if (active.runTarget) {active.elapsedMs = sessionElapsed; active.completed = completed;}
  if (active.focus) {active.focus.elapsedMs=sessionElapsed;active.focus.completed=completed;}
  if(active.benchmark){active.benchmark.elapsedMs=sessionElapsed;active.benchmark.completed=completed;}
  save();
  active = null;
  q = null;
  paused = false;
  const attempts = data.attempts.filter((a) => a.sessionId === id),
    s = summary(attempts);
  render();
  if(session.focus){
    showDialog(`${drillResults(session,attempts)}${sessionNextActions()}`);return;
  }
  if(session.benchmark){
    const result=benchmarkResult(session,data.attempts),timed=attempts.filter(timingEligible);
    showDialog(`<h2>${result.complete?"Benchmark complete":"Benchmark ended"}</h2><p>${result.total}/${result.target} · ${modeName(session.mode)} · ${formatName(formatOf(session))}</p><p class="muted">${s.eligibleTotal} eligible · ${s.timedCount} timed</p><div class="summary-grid"><div><strong>${s.eligibleTotal?s.accuracy.toFixed(0)+"%":"—"}</strong><span>Independent accuracy</span></div><div><strong>${fmtTime(s.medianMs)}</strong><span>Median recall</span></div><div><strong>${timed.length?Math.round(timed.filter(a=>a.elapsedMs!<=data.settings.speedTarget*1000).length/timed.length*100)+"%":"—"}</strong><span>Within ${data.settings.speedTarget}s</span></div><div><strong>${runTime(sessionElapsed)}</strong><span>Active time</span></div></div>${sessionNextActions()}`);return;
  }
  if (session.runTarget) {
    showDialog(`${runResults(session)}${sessionNextActions()}`);
    return;
  }
  showDialog(
    `<h2>Session results</h2><p>${s.total} questions answered in ${timer(sessionElapsed)} of active practice.</p><div class="summary-grid"><div><strong>${s.eligibleTotal ? s.accuracy.toFixed(0) + "%" : "—"}</strong><span>Independent accuracy</span></div><div><strong>${fmtTime(s.medianMs)}</strong><span>Median recall</span></div><div><strong>${s.wrong}</strong><span>First-answer misses</span></div><div><strong>${s.hints}</strong><span>Hints used</span></div></div>${sessionNextActions()}`,
  );
}
function tick() {
  const now = performance.now(),
    delta = now - lastTick;
  lastTick = now;
  if (active && !paused && !document.hidden) {
    if (delta > 5000) {
      paused = true;
      if (q && q.firstCorrect === null) q.interrupted = true;
      render();
      return;
    }
    sessionElapsed += delta;
    if (q && !q.done) q.elapsed += delta;
  }
}
setInterval(() => {
  tick();
  if (!active || paused) return;
  if (sessionTarget(active)===undefined && sessionElapsed >= active.duration) {
    finish();
    return;
  }
  const remain = document.querySelector("#remaining"),
    bar = document.querySelector<HTMLElement>("#session-bar");
  if (remain) remain.textContent = (sessionTarget(active)!==undefined) ? runTime(sessionElapsed) : timer(active.duration - sessionElapsed);
  if (bar)
    bar.style.width = `${(sessionTarget(active)!==undefined) ? data.attempts.filter(a => a.sessionId === active!.id && (a.id !== q?.id || q.done)).length / sessionTarget(active)! * 100 : Math.min(100, (sessionElapsed / active.duration) * 100)}%`;
}, 200);
setInterval(()=>{if(!active && view==="practice" && !document.querySelector("dialog[open]"))render();},60000);

document.addEventListener("visibilitychange", () => {
  if (active) {
    tick();
    if (document.hidden) {
      paused = true;
      if (q && q.firstCorrect === null) q.interrupted = true;
    }
    render();
  }
});
window.addEventListener("storage", (e) => {
  if (e.key !== STORE) return;
  if (active) {
    storageConflict = true;
    paused = true;
    if (q && q.firstCorrect === null) q.interrupted = true;
    storageProblem =
      "Another tab changed your progress. Reload this tab before continuing.";
  } else
    try {
      data = e.newValue ? validate(JSON.parse(e.newValue)) : emptyData();
      period = data.settings.statsPeriod ?? "7";
      reportFormat = formatOf(data.settings);
      sequenceReportFormat = data.settings.sequenceAnswerFormat ?? "multiple-choice";
    } catch {
      storageProblem =
        "Another tab changed your saved data. Reload before continuing.";
    }
  render();
});
function galleryStep(gallery:HTMLElement) {
  return gallery.querySelector<HTMLElement>(".gallery-slide")?.offsetWidth || gallery.clientWidth;
}
function deck() {
  const tabs=selector([["browse","Cards"],["ribbon","Ribbon"],["grid","Grid"]],deckMode,"deck-mode","Deck view");
  if(deckMode==="grid") {
    chrome(`<section class="selection-panel">${tabs}</section><div class="deck-grid" aria-label="Mnemonica deck">${STACK.map((_,i)=>`<button data-browse-position="${i+1}" data-exposure-position="${i+1}" class="deck-grid-card ${i===deckIndex?"selected":""}" aria-label="Position ${i+1}, ${cardName(i+1)}"><span>${i+1}</span>${cardImage(i+1)}</button>`).join("")}</div>`);
    observeBrowsingExposure();
    return;
  }
  chrome(`<section class="selection-panel">${tabs}</section><div class="gallery ${deckMode==="ribbon"?"gallery-ribbon":""}" tabindex="0" aria-label="Mnemonica deck, swipe or use arrow keys">${STACK.map((_,i)=>`<article class="gallery-slide" data-exposure-position="${i+1}" aria-label="Position ${i+1}, ${cardName(i+1)}"><div class="position-pill">${i+1}<span> / 52</span></div><div class="gallery-card">${cardImage(i+1)}</div></article>`).join("")}</div><div class="gallery-controls"><button class="round" data-action="previous" aria-label="Previous card">${uiIcon("left")}</button><span id="deck-position">${deckIndex+1} of 52</span><button class="round" data-action="following" aria-label="Next card">${uiIcon("right")}</button></div><span id="jump-value" class="sr-only">${deckIndex+1}</span><input id="jump" type="range" min="1" max="52" value="${deckIndex+1}" aria-label="Jump to deck position"/>`);
  const gallery=document.querySelector<HTMLDivElement>(".gallery")!;
  gallery.scrollLeft=galleryStep(gallery)*deckIndex;
  gallery.addEventListener("scroll",()=>{
    if(view!=="deck"||!gallery.isConnected)return;
    deckIndex=Math.max(0,Math.min(51,Math.round(gallery.scrollLeft/galleryStep(gallery))));
    document.querySelector("#deck-position")!.textContent=`${deckIndex+1} of 52`;
    document.querySelector("#jump-value")!.textContent=String(deckIndex+1);
    (document.querySelector("#jump") as HTMLInputElement).value=String(deckIndex+1);
    // Symmetric Ribbon padding makes scrollLeft / step identify the center card.
    const step=galleryStep(gallery),padding=deckMode==="ribbon"?(gallery.clientWidth-step)/2:0;
    const first=Math.max(0,Math.floor((gallery.scrollLeft-padding)/step));
    const last=Math.min(51,Math.ceil((gallery.scrollLeft+gallery.clientWidth-padding)/step)-1);
    for(let i=first;i<=last;i++)noteBrowsingExposure(i+1);
    saveUi();
  },{passive:true});
  noteBrowsingExposure(deckIndex+1);
  gallery.addEventListener("keydown",e=>{
    if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();goDeck(deckIndex+(e.key==="ArrowRight"?1:-1));}
  });
  galleryObserver=new ResizeObserver(()=>gallery.scrollTo({left:galleryStep(gallery)*deckIndex,behavior:"instant"}));
  galleryObserver.observe(gallery);
  observeBrowsingExposure(gallery);
}
function noteBrowsingExposure(position:number) {
  lastExposure.set(position,Date.now());
  if(active && q && q.position===position && q.firstCorrect===null && !q.exposed){
    q.exposed=true;
    saveUi();
  }
}
function observeBrowsingExposure(root:HTMLElement|null=null) {
  if(typeof IntersectionObserver==="undefined")return;
  deckExposureObserver=new IntersectionObserver(entries=>{
    if(view!=="deck" && !(active && view==="progress"))return;
    for(const entry of entries)if(entry.isIntersecting&&entry.target.isConnected)
      noteBrowsingExposure(Number((entry.target as HTMLElement).dataset.exposurePosition));
  },{root,threshold:0.6});
  app.querySelectorAll<HTMLElement>("[data-exposure-position]").forEach(el=>deckExposureObserver!.observe(el));
}
function goDeck(index:number,instant=false) {
  deckIndex=Math.max(0,Math.min(51,index));saveUi();
  const gallery=document.querySelector<HTMLDivElement>(".gallery");
  gallery?.scrollTo({left:galleryStep(gallery)*deckIndex,behavior:instant||matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
}
function filtered(window = period) {
  return reportEvidence(data.attempts,filter as Parameters<typeof reportEvidence>[1],reportAnswerFormat(),window);
}
function resultsCoverage(attempts: Attempt[]) {
  const total=filtered("all").length;
  const firstAt=attempts.reduce((at,a)=>Math.min(at,a.at),Infinity),lastAt=attempts.reduce((at,a)=>Math.max(at,a.at),0);
  const showYear=attempts.length>0 && [firstAt,lastAt].some(at=>new Date(at).getFullYear()!==new Date(Date.now()).getFullYear());
  const date=(at:number)=>new Date(at).toLocaleDateString(undefined,{month:"short",day:"numeric",...(showYear?{year:"numeric" as const}:{})});
  const first=attempts.length?date(firstAt):"",last=attempts.length?date(lastAt):"";
  return `<div class="results-coverage" aria-label="Results coverage">${attempts.length} of ${total} answers${first?` · ${esc(first)}${first===last?"":" – "+esc(last)}`:""}</div>`;
}
function trend(): string {
  // Chart history is independent of report totals and always includes whole days.
  let attempts=filtered("all");
  if(trendPeriod!=="all"){
    const start=new Date(Date.now());start.setHours(0,0,0,0);start.setDate(start.getDate()-(Number(trendPeriod)-1));
    attempts=attempts.filter(a=>a.at>=start.getTime());
  }
  const range=`<div class="trend-range">${selector([["7","7 days"],["30","30 days"],["90","90 days"],["all","All time"]],trendPeriod,"trend-period","Graph history range")}</div>`;
  const formats:AnswerFormat[]=reportFormat==="all"?["direct-recall","multiple-choice"]:[reportFormat];
  const series=formats.map(format=>progressTrend(data.sessions,attempts,format,Number.MAX_SAFE_INTEGER)).filter(s=>s.count>0);
  if(!series.length)return `<div class="chart progress-trend"><div class="chart-title"><span>General practice trend</span></div>${range}<p class="trend-note">No eligible general-practice answers in this graph range. Focused drills stay in your history.</p></div>`;
  return series.map((series,index)=>{
    const {points}=series;
    const heading=`<div class="chart-title"><span>General practice trend</span><small>${formatName(series.format)}</small></div>`;
    const latest=points.at(-1)!;
    const maxSeconds=Math.max(data.settings.speedTarget,Math.ceil(Math.max(...points.map(p=>(p.stats.medianMs??0)/1000))));
    const firstAt=points[0].at,lastAt=latest.at;
    const positioned=points.map(p=>({...p,x:firstAt===lastAt?190:42+(p.at-firstAt)*296/(lastAt-firstAt)}));
    const accuracyY=(accuracy:number)=>142-accuracy*1.06;
    const speedY=(ms:number)=>142-ms/1000/maxSeconds*106;
    const shortDate=(at:number)=>esc(new Date(at).toLocaleDateString(undefined,{month:"short",day:"numeric"}));
    const fullDate=(at:number)=>esc(new Date(at).toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"}));
    const path=(metric:"accuracy"|"speed")=>{
      let gap=true;
      return positioned.map(p=>{
        const value=metric==="accuracy"?p.stats.accuracy:p.stats.medianMs;
        if(value===null){gap=true;return "";}
        const point=`${gap?"M":"L"}${p.x},${metric==="accuracy"?accuracyY(value):speedY(value)}`;
        gap=false;return point;
      }).join(" ");
    };
    return `<div class="chart progress-trend">${heading}${index===0?range:""}<div class="trend-legend"><span class="accuracy-key">Accuracy (%)</span><span class="speed-key">Median recall (sec)</span><span class="target-key">${data.settings.speedTarget}s target</span></div><svg viewBox="0 0 380 185" role="img" aria-label="Daily general-practice accuracy and median correct recall time. Focused drills excluded. All eligible answers from each day are included."><text x="8" y="19" font-size="10" fill="#79b7ff">%</text><text x="350" y="19" font-size="10" fill="#d1b6ff">sec</text>${[0,50,100].map(n=>`<line x1="42" x2="338" y1="${accuracyY(n)}" y2="${accuracyY(n)}" stroke="#2c3e5a" stroke-dasharray="3 4"/><text x="30" y="${accuracyY(n)+3}" text-anchor="end" font-size="10" fill="#79b7ff">${n}</text><text x="350" y="${accuracyY(n)+3}" font-size="10" fill="#d1b6ff">${Number((maxSeconds*n/100).toFixed(1))}</text>`).join("")}<line class="speed-target-line" x1="42" x2="338" y1="${speedY(data.settings.speedTarget*1000)}" y2="${speedY(data.settings.speedTarget*1000)}" stroke="#9aabc6" stroke-dasharray="5 5"/><path d="${path("accuracy")}" fill="none" stroke="#79b7ff" stroke-width="2.5"/><path d="${path("speed")}" fill="none" stroke="#d1b6ff" stroke-width="2.5"/>${positioned.map(p=>`<circle cx="${p.x}" cy="${accuracyY(p.stats.accuracy)}" r="${points.length>45?2:3.5}" opacity="${p.lowSample?0.5:1}" fill="#79b7ff"><title>${fullDate(p.at)}: ${p.stats.accuracy.toFixed(0)}% across ${p.stats.eligibleTotal} answers, ${p.mappings} mappings${p.lowSample?" · small sample":""}</title></circle>${p.stats.medianMs===null?"":`<circle cx="${p.x}" cy="${speedY(p.stats.medianMs)}" r="${points.length>45?2:3.5}" opacity="${p.timingLowSample?0.5:1}" fill="#d1b6ff"><title>${fullDate(p.at)}: ${fmtTime(p.stats.medianMs)} median, ${p.stats.timedCount} timed answers</title></circle>`}`).join("")}<text x="${firstAt===lastAt?190:42}" y="171" text-anchor="${firstAt===lastAt?"middle":"start"}" font-size="10" fill="#9aabc6">${shortDate(firstAt)}</text>${firstAt===lastAt?"":`<text x="338" y="171" text-anchor="end" font-size="10" fill="#9aabc6">${shortDate(lastAt)}</text>`}</svg><p class="trend-note">Whole-day totals · all eligible general-practice answers · drills excluded. Range applies to this graph only.</p><details><summary>Daily accuracy &amp; speed</summary><div class="table-wrap"><table><thead><tr><th>Through</th><th>Answers</th><th>Mappings</th><th>Accuracy</th><th>Median</th></tr></thead><tbody>${[...points].reverse().map(p=>`<tr><td>${fullDate(p.at)}${p.lowSample?"<br/><small>Small sample</small>":""}</td><td>${p.stats.eligibleTotal}<br/><small>${p.stats.timedCount} timed</small></td><td>${p.mappings}</td><td>${p.stats.accuracy.toFixed(0)}%</td><td>${fmtTime(p.stats.medianMs)}</td></tr>`).join("")}</tbody></table></div></details></div>`;
  }).join("");
}
function runResults(session: Session) {
  const r = sequenceResult(session, data.attempts);
  return `<h2>${r.complete ? "Deck completed" : "Run ended early"}</h2><p>${sessionDirectionName(session)} · ${formatName(formatOf(session))} · ${r.total}/52 answered · start position ${session.startPosition}</p><div class="summary-grid"><div><strong>${runTime(r.elapsedMs)}</strong><span>Active time</span></div><div><strong>${r.accuracy.toFixed(0)}%</strong><span>First-answer accuracy</span></div><div><strong>${runTime(r.scoredMs)}</strong><span>Scored time</span></div><div><strong>+${r.penalties * 5}s</strong><span>${r.penalties} penalties</span></div></div>`;
}
function sequenceBests() {
  const formats: AnswerFormat[] = sequenceReportFormat === "all" ? ["multiple-choice","direct-recall"] : [sequenceReportFormat];
  const directions = (["sequence-forward","sequence-backward"] as SequenceDirection[]).filter(dir => filter === "sequence" || filter === dir);
  return `<section class="report-section" aria-label="Full-deck records"><div class="summary-grid">${directions.flatMap(dir => formats.map(format => {
    const runs = sequenceRuns(data.sessions,data.attempts,dir,format,period);
    const best = [...runs].sort((a,b) => a.r.scoredMs! - b.r.scoredMs!)[0];
    const latest = runs.at(-1);
    return `<div><span>${dir === "sequence-forward" ? "Forward" : "Backward"} · ${formatName(format)}</span><strong>${best ? runTime(best.r.scoredMs) : "—"}</strong><span>Best scored time · ${runs.length} completed</span>${best ? `<p class="muted compact">${runTime(best.r.elapsedMs)} raw · ${best.r.accuracy.toFixed(0)}% accuracy</p>` : ""}${latest ? `<p class="muted compact">Latest: ${runTime(latest.r.scoredMs)}</p>` : ""}</div>`;
  })).join("")}</div></section>`;
}
function sequenceTrend() {
 const all=sequenceRuns(data.sessions,data.attempts,filter as SequenceDirection|"sequence",sequenceReportFormat,period);
 const formats:AnswerFormat[]=sequenceReportFormat==="all"?["direct-recall","multiple-choice"]:[sequenceReportFormat];
 return formats.map(format=>{
  const runs=all.filter(x=>formatOf(x.s)===format).slice(-20);if(!runs.length)return "";
  const max=Math.max(...runs.map(x=>x.r.scoredMs!),1000);
  const x=(i:number)=>runs.length===1?192:44+i*296/(runs.length-1),y=(ms:number)=>140-ms/max*110;
  const series=(["sequence-forward","sequence-backward"] as const).map(direction=>({direction,label:direction==="sequence-forward"?"Forward":"Backward",color:direction==="sequence-forward"?"#79b7ff":"#d1b6ff",points:runs.map((run,i)=>({...run,i})).filter(run=>run.s.mode===direction)})).filter(s=>s.points.length);
  return `<div class="chart run-trend"><div class="chart-title"><span>Sequence runs</span><small>${formatName(format)} · ${runs.length} ${runs.length===1?"run":"runs"}</small></div><div class="trend-legend">${series.map(s=>`<span class="sequence-direction" style="color:${s.color}">${s.label} · ${s.points.length} ${s.points.length===1?"run":"runs"}</span>`).join("")}</div><div class="trend-legend sequence-metrics"><span class="scored-key">Scored time</span><span class="raw-key">Raw time</span></div><svg viewBox="0 0 380 180" role="img" aria-label="Forward and backward sequence times are separate series. Solid lines show scored time; dashed lines show raw time. A first run is a single point.">${[0,0.5,1].map(f=>`<line x1="44" x2="340" y1="${y(max*f)}" y2="${y(max*f)}" stroke="#2c3e5a" stroke-dasharray="3 4"/><text x="38" y="${y(max*f)+3}" text-anchor="end" font-size="9" fill="#9aabc6">${runTime(max*f)}</text>`).join("")}${series.map(s=>`<g data-series-direction="${s.direction}" aria-label="${s.label}">${(["elapsedMs","scoredMs"] as const).map(metric=>`${s.points.length>1?`<polyline data-metric="${metric}" points="${s.points.map(p=>`${x(p.i)},${y(p.r[metric]!)}`).join(" ")}" fill="none" stroke="${s.color}" stroke-width="${metric==="scoredMs"?2.5:1.5}" ${metric==="elapsedMs"?'stroke-dasharray="5 4" opacity="0.65"':""}/>`:""}${s.points.map(p=>`<circle data-metric="${metric}" cx="${x(p.i)}" cy="${y(p.r[metric]!)}" r="${metric==="scoredMs"?3.5:2.5}" fill="${metric==="scoredMs"?s.color:"#101d31"}" stroke="${s.color}"><title>${fmtDate(p.s.startedAt)} · ${s.label} · ${formatName(format)}: ${runTime(p.r[metric]!)} ${metric==="scoredMs"?"scored":"raw"}, ${p.r.accuracy.toFixed(0)}% accuracy</title></circle>`).join("")}`).join("")}</g>`).join("")}<text x="${runs.length===1?192:44}" y="166" text-anchor="${runs.length===1?"middle":"start"}" font-size="10" fill="#9aabc6">${fmtDate(runs[0].s.startedAt)}</text>${runs.length===1?"":'<text x="340" y="166" text-anchor="end" font-size="10" fill="#9aabc6">Latest</text>'}</svg><div class="table-wrap"><table><thead><tr><th>Run</th><th>Raw</th><th>Scored</th><th>Accuracy</th></tr></thead><tbody>${[...runs].reverse().map(({s,r})=>`<tr><td>${fmtDate(s.startedAt)}<br/><small>${s.mode==="sequence-forward"?"Forward":"Backward"} · ${formatName(format)}</small></td><td>${runTime(r.elapsedMs)}</td><td>${runTime(r.scoredMs)}</td><td>${r.accuracy.toFixed(0)}%</td></tr>`).join("")}</tbody></table></div></div>`;
 }).join("");
}
function directionInsights() {
  const evidence = reportEvidence(data.attempts,"all",reportFormat,period);
  const comparison = directionComparison(evidence);
  const note = comparison.reason === "insufficient" ? "Build evidence in both directions before choosing a focus. Comparisons need 20 eligible answers across two sessions per direction, covering at least 10 shared cards."
    : comparison.reason === "accuracy" ? `Focus on ${modeName(comparison.focus!)}: accuracy is ${comparison.accuracyGap.toFixed(0)} percentage points lower on shared cards.`
    : comparison.reason === "speed" ? `Focus on ${modeName(comparison.focus!)}: ${comparison.accuracyGap < 5 ? "accuracy is similar, but " : ""}median correct recall is ${fmtTime(comparison.speedGapMs)} slower on shared cards.`
    : comparison.reason === "tradeoff" ? "One direction is faster, while the other is more accurate. Prioritize clean recall before pushing for speed."
    : "No clear direction gap in recent practice. Keep both directions in rotation.";
  const cues = mappingInsights(evidence,data.settings.speedTarget,comparison.focus);
  const subset = cues.recentMisses >= 5 ? `${cues.concentratedMappings} mappings account for ${cues.coveredMisses} of ${cues.recentMisses} recent first-answer misses.` :
    cues.slowMappings ? `${cues.slowMappings} mappings are usually correct but still above your ${data.settings.speedTarget}s target.` :
    cues.variableMappings ? `${cues.variableMappings} mappings have variable recall times.` : "";
  return `<section class="report-section direction-comparison"><div class="summary-grid direction-cards">${(["card-number","number-card"] as const).map(dir => {
    const s = dir === "card-number" ? comparison.card : comparison.number;
    return `<div class="direction-card ${comparison.focus === dir ? "focus-direction" : ""}"><h3>${modeName(dir)}</h3><strong>${s.eligibleTotal ? s.accuracy.toFixed(0)+"%" : "—"}</strong><span>Independent accuracy</span><div class="direction-speed">${fmtTime(s.medianMs)}</div><span>Median recall</span><p class="muted compact">${s.eligibleTotal} eligible answers</p><button class="secondary" data-practice-direction="${dir}" ${active?"disabled":""}>Practice</button></div>`;
  }).join("")}</div>${comparison.reason!=="insufficient"?`<div class="practice-focus"><p>${note}</p>${subset?`<p>${subset}</p>`:""}</div>`:""}</section>`;
}
function weakestSet() {
 const directions:Direction[]=practiceType==="sequence"?(focusBothDirections?["sequence-forward","sequence-backward"]:[sequenceDirection]):data.settings.mode==="mixed"?["card-number","number-card"]:[data.settings.mode];
 const format=practiceFormat();
 return {format,mappings:weakestMappings(data.attempts,directions,format,data.settings.speedTarget,Date.now(),data.settings.focusSize??5)};
}
function needsWork() {
 const {format,mappings}=weakestSet();
 return `<section class="weakest-panel" aria-label="Drill weakest"><h2 class="exercise-heading">Drill weakest</h2>${practiceType==="sequence"?selector([["selected","Selected direction"],["both","Both directions"]],focusBothDirections?"both":"selected","focus-sequence-scope","Sequence drill directions"):""}${selector([["5","5"],["6","6"],["8","8"]],String(data.settings.focusSize??5),"focus-size","Drill size")}<p>${mappings.length?`${mappings.length} mappings · 3 rounds · ${formatName(format)}. Recent accuracy and recall speed choose the set. A mapping is one card in one direction.`:"Build some history in this direction and format first."}</p>${mappings.length?`<details><summary>View selected mappings (${mappings.length})</summary><div class="weakest-list">${mappings.map(m=>`<div class="weakest-row"><span><strong>${m.direction==="card-number"?cardName(m.position):"Position "+m.position}</strong><small>${modeName(m.direction)}</small></span><span><strong>${m.model.category}</strong><small>${fmtTime(m.model.recent.medianMs)}</small></span></div>`).join("")}</div></details><button class="secondary" data-action="drill-weakest" ${storageProblem?"disabled":""}>Drill weakest ${mappings.length}</button><small class="exercise-note">Train now, then recheck after 30 minutes and the next day.</small>`:""}</section>`;
}
function startPlannedFocus(focus:FocusMapping[],format:AnswerFormat,details?:Pick<FocusPlan,"kind"|"passes"|"sourceSessionId"|"recheckStage">) {
 if(active || !focus.length || storageProblem)return;
 practiceType=isSequence(focus[0].direction)?"sequence":"position";
 const mode:Mode=practiceType==="sequence"?focus[0].direction:new Set(focus.map(m=>m.direction)).size>1?"mixed":focus[0].direction;
 if(practiceType==="sequence")data.settings.sequenceAnswerFormat=format;else data.settings.answerFormat=format;
 start(mode,1,focus,format,details);
}
function startFocus() {
 const {format,mappings}=weakestSet();startPlannedFocus(mappings.map(({position,direction})=>({position,direction})),format,{kind:"weakest"});
}
function practiceRechecks() {
 const format=practiceType==="sequence"?data.settings.sequenceAnswerFormat??"multiple-choice":formatOf(data.settings);
 const reviews=rechecks(data).filter(r=>r.format===format && isSequence(r.mappings[0].direction)===(practiceType==="sequence"));
 if(!reviews.length)return "";
 const row=(r:ReturnType<typeof rechecks>[number])=>{
  const source=data.sessions.find(s=>s.id===r.sourceId)!;
  const sourceDate=new Date(source.endedAt!).toLocaleString(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
  const available=r.ready?"Ready now":"Available "+new Date(r.due).toLocaleString(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
  const direction=new Set(r.mappings.map(m=>m.direction)).size>1?"Both directions":modeName(r.mappings[0].direction);
  return `<div class="recheck-item"><button class="secondary" data-recheck="${esc(r.sourceId)}" data-recheck-stage="${r.stage}" ${!r.ready||storageProblem?"disabled":""}>Recheck ${r.mappings.length} ${r.mappings.length===1?"mapping":"mappings"}</button><small>${direction} · ${available}<br/>${r.stage==="later"?"After a 30-minute delay":"Next-day follow-up"} · ${esc(sourceDate)} drill</small></div>`;
 };
 return `<section class="recheck-panel" aria-label="Delayed rechecks"><h2 class="exercise-heading">Recheck what stuck</h2><p class="recheck-intro">One question per mapping, 30 minutes after a drill and again the next day.</p>${reviews.slice(0,3).map(row).join("")}${reviews.length>3?`<details><summary>More rechecks (${reviews.length-3})</summary>${reviews.slice(3).map(row).join("")}</details>`:""}</section>`;
}
function selectedConfusions() {
 let format=reportAnswerFormat()==="all"?(filter.startsWith("sequence")?data.settings.sequenceAnswerFormat??"multiple-choice":formatOf(data.settings)):reportAnswerFormat() as AnswerFormat;
 const evidence=filtered();let pairs=confusionPairs(evidence,format);
 if(!pairs.length&&reportAnswerFormat()==="all"){format=format==="direct-recall"?"multiple-choice":"direct-recall";pairs=confusionPairs(evidence,format);}
 return {format,pairs};
}
function confusionsPanel() {
 const {format,pairs}=selectedConfusions();
 return `<details class="report-section confusion-panel"><summary>Confusions${pairs.length?" ("+pairs.length+")":""}</summary>${pairs.length?pairs.slice(0,3).map((p,i)=>`<div class="confusion-row"><span>${p.positions.map(position=>esc(p.direction==="card-number"?cardName(position):"Position "+position)).join(" ↔ ")}<small>${modeName(p.direction)} · ${p.count} wrong submissions · ${formatName(format)}</small></span><button class="secondary" data-confusion="${i}" ${active?"disabled":""}>Practice pair</button></div>`).join(""):'<p class="muted">New wrong answers will appear here. Earlier guesses were not recorded.</p>'}</details>`;
}
function benchmarkHistory(attempts:Attempt[]) {
 const ids=new Set(attempts.map(a=>a.sessionId)),sessions=data.sessions.filter(s=>s.endedAt!==null&&s.benchmark&&ids.has(s.id)).slice(-10).reverse();
 if(!sessions.length)return "";
 return `<details class="report-section"><summary>Benchmarks (${sessions.length})</summary><div class="table-wrap"><table><thead><tr><th>Benchmark</th><th>Accuracy</th><th>Median</th></tr></thead><tbody>${sessions.map(s=>{const stats=summary(attempts.filter(a=>a.sessionId===s.id)),r=benchmarkResult(s,data.attempts);return `<tr><td>${fmtDate(s.startedAt)}<small>${modeName(s.mode)} · ${formatName(formatOf(s))}<br/>${r.total}/${r.target} · ${r.complete?"complete":"partial"}<br/>${stats.eligibleTotal} eligible · ${stats.timedCount} timed</small></td><td>${stats.eligibleTotal?stats.accuracy.toFixed(0)+"%":"—"}</td><td>${fmtTime(stats.medianMs)}</td></tr>`;}).join("")}</tbody></table></div></details>`;
}
function sessionDirectionName(s:Session) {
 return s.focus&&new Set(s.focus.mappings.map(m=>m.direction)).size>1?(isSequence(s.mode)?"Both sequence directions":"Mixed directions"):modeName(s.mode);
}
function sessionLabel(s:Session,count:number) {
 return s.benchmark?`Benchmark · ${count}/${s.benchmark.mappings.length}`:s.focus?`${s.focus.kind==="recheck"?"Recheck":"Drill"} ${s.focus.mappings.length} · ${count}/${s.focus.target}`:s.runTarget?`${count}/52`:`${s.duration/60000} min · ${count} answered`;
}
function perCardResults(attempts:Attempt[]) {
 const sequence=filter.startsWith("sequence");
 const rows=sequence?STACK.map((_,i)=>({position:i+1,stats:summary(attempts.filter(a=>a.position===i+1)),weakest:null})):cardRanking(attempts,filter as "all"|"card-number"|"number-card",data.settings.speedTarget,cardSort);
 return `<details id="all-cards" data-disclosure="cards" class="report-section" ${cardsExpanded?"open":""}><summary>All 52 cards <small class="card-table-scope">· ${period === "all" ? "All time" : period+" days"}</small></summary>${sequence?"":`<select id="card-sort" class="card-sort-select" aria-label="Card order">${([["position","Position"],["mastery","Weakest recall"],["speed","Slowest recent recall"],["accuracy","Lowest recent accuracy"],["misses","Latest first miss"]] as const).map(([id,label])=>`<option value="${id}" ${cardSort===id?"selected":""}>${label}</option>`).join("")}</select>`}<div class="table-wrap"><table class="deck-table"><thead><tr><th>Position / card</th><th>Answers</th><th>Accuracy</th><th>Median</th></tr></thead><tbody>${rows.map(({position,stats:ss,weakest:m})=>`<tr data-exposure-position="${position}"><td><button class="card-detail" data-position="${position}"><span class="position-number">${position}</span><span>${cardName(position)}${m?`<small class="recall-label" title="Recall score ${m.score.toFixed(0)}/100">${m.category}${filter==="all"?m.direction==="card-number"?" · C → #":" · # → C":""}${m.consistency==="Variable"?" · variable":""}</small>`:""}</span></button></td><td>${ss.total||"—"}${!sequence&&ss.total?`<small class="sample-count">${ss.timedCount} timed</small>`:""}</td><td><span class="accuracy ${ss.eligibleTotal&&ss.accuracy<75?"low":""}">${ss.eligibleTotal?ss.accuracy.toFixed(0)+"%":"—"}</span></td><td>${fmtTime(ss.medianMs)}</td></tr>`).join("")}</tbody></table></div></details>`;
}
function emptyResults() {
  const sequence = filter.startsWith("sequence");
  const action = sequence ? 'data-action="sequence-setup"' : 'data-action="position-setup"';
  return `<div class="empty"><h2>No results in this view</h2>${active?"":`<button class="primary" ${action}>${sequence ? "Go to sequence quiz" : "Go to practice"}</button>`}</div>`;
}

function automaticPanel(format:AnswerFormat) {
 const {cards,automatic}=automaticCoverage(data.attempts,format,data.settings.speedTarget);
 return `<details class="mastery-coverage" data-automatic-format="${format}"><summary>
  <strong>${automatic}<small> / 52</small></strong><span>Automatic both ways<small>Current · ${formatName(format)}</small></span>
 </summary><p>Recent recall across all practice dates. Each direction must independently meet the Automatic criteria.</p>
 <div class="table-wrap"><table><thead><tr><th>Position / card</th><th>Card → number</th><th>Number → card</th></tr></thead><tbody>
 ${cards.map(card=>`<tr data-exposure-position="${card.position}"><th scope="row">${card.position} · ${cardName(card.position)}</th><td>${card.cardNumber}</td><td>${card.numberCard}</td></tr>`).join("")}
 </tbody></table></div></details>`;
}
function progress() {
  const sequence=filter.startsWith("sequence");
  const attempts = filtered(),
    s = summary(attempts),
    slow = attempts.filter(timingEligible),
    within = slow.filter(
      (a) => a.elapsedMs! <= data.settings.speedTarget * 1000,
    ).length;
  const accuracy=sequence
    ? (attempts.length ? attempts.filter(independent).length/attempts.length*100 : null)
    : (s.eligibleTotal ? s.accuracy : null);
  const formats:AnswerFormat[]=reportFormat==="all"?["direct-recall","multiple-choice"]:[reportFormat];
  const mastery=sequence?"":formats.map(automaticPanel).join("");
  const sessions = [...data.sessions]
    .reverse()
    .filter(session => session.id!==active?.id && (filter === "all" ? !isSequence(session.mode) : filter === "sequence" ? isSequence(session.mode) : session.mode === filter || session.focus?.mappings.some(m=>m.direction===filter) || (!isSequence(filter) && session.mode === "mixed")) &&
      (period === "all" || session.startedAt >= Date.now() - Number(period) * 86400000) && (reportAnswerFormat() === "all" || formatOf(session) === reportAnswerFormat()));
  chrome(
    `<section class="progress-controls" aria-label="Progress filters"><div class="segmented quiz-type-toggle" role="group" aria-label="Quiz type">${[["position","Position practice"],["sequence","Sequence quiz"]].map(([id,label]) => `<button data-stats-type="${id}" aria-pressed="${(filter.startsWith("sequence") ? "sequence" : "position") === id}" class="${(filter.startsWith("sequence") ? "sequence" : "position") === id ? "selected" : ""}">${label}</button>`).join("")}</div><div class="segmented practice-toggle position-directions" role="group" aria-label="${filter.startsWith("sequence") ? "Sequence direction" : "Practice type"}">${(filter.startsWith("sequence") ? [["sequence-forward","Forward"],["sequence-backward","Backward"],["sequence","Combined"]] : [["all","Mixed"],["card-number","Card → number"],["number-card","Number → card"]]).map(([id,label]) => `<button data-stats-direction="${id}" aria-pressed="${filter === id}" class="${filter === id ? "selected" : ""}">${label}</button>`).join("")}</div>${formatToggle(reportAnswerFormat(),"report")}<div class="segmented stats-period-toggle" role="group" aria-label="Statistics period">${[["7","7 days"],["30","30 days"],["all","All time"]].map(([id,label]) => `<button data-stats-period="${id}" aria-pressed="${period === id}" class="${period === id ? "selected" : ""}">${label}</button>`).join("")}</div>${resultsCoverage(attempts)}</section><div class="summary-grid stat-cards"><div><strong>${accuracy===null?"—":accuracy.toFixed(0)+"%"}</strong><span>${sequence?"First-try accuracy":"Independent accuracy"}</span></div><div><strong>${fmtTime(s.medianMs)}</strong><span>Median recall</span></div><div><strong>${s.total}</strong><span>Questions answered</span></div><div><strong>${slow.length ? Math.round((within / slow.length) * 100) + "%" : "—"}</strong><span>Within ${data.settings.speedTarget}s target</span></div></div>${mastery}${confusionsPanel()}${filter.startsWith("sequence")?"":trend()}${!s.total ? emptyResults() : `${filter.startsWith("sequence") ? sequenceTrend() : ""}<div class="report-notes"><span>${s.wrong} first-answer misses</span><span>${s.hints} questions with hints</span><span>${new Set(attempts.map((a) => a.position)).size}/52 cards practiced</span></div>`}${filter.startsWith("sequence") ? sequenceBests() : directionInsights()}${filter.startsWith("sequence")?"":benchmarkHistory(attempts)}${perCardResults(attempts)}<details id="session-history" data-disclosure="history" class="report-section" ${historyExpanded?"open":""}><summary>Sessions (${sessions.length})</summary>${
      sessions.length
        ? `<div class="history-list">${sessions
            .slice(0, historyLimit)
            .map((session) => {
              const sessionAttempts = attempts.filter((a) => a.sessionId === session.id);
              const ss = session.focus?drillSummary(sessionAttempts).practice:summary(sessionAttempts);
              const run = session.runTarget ? sequenceResult(session, data.attempts) : null;
              return `<div class="history-entry"><button class="history-row" data-session="${esc(session.id)}"><div><strong>${fmtDate(session.startedAt)} · ${new Date(session.startedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</strong><span>${!isSequence(filter) && filter !== "all" ? modeName(filter as Direction) : sessionDirectionName(session)} · ${run ? `${run.total}/52 · ${run.complete ? "complete" : "partial"} · ${formatName(formatOf(session))}` : `${sessionLabel(session,data.attempts.filter(a=>a.sessionId===session.id).length)} · ${formatName(formatOf(session))}`}</span></div><div><strong>${run ? run.accuracy.toFixed(0) + "%" : ss.eligibleTotal ? ss.accuracy.toFixed(0) + "%" : "—"}</strong>${session.focus?"<small>Practice</small>":""}<span>${run ? runTime(run.scoredMs) : fmtTime(ss.medianMs)}</span></div></button><button class="delete-session" data-delete-session="${esc(session.id)}" ${active?"disabled":""} aria-label="Delete session from ${esc(fmtDate(session.startedAt))}">${uiIcon("trash")}</button></div>`;
            })
            .join(
              "",
            )}</div>${sessions.length > historyLimit ? '<button class="text-button" data-action="more-history">Show more sessions</button>' : ""}`
        : '<p class="muted">No sessions in this period.</p>'
    }</details>${recentlyDeleted()}<div class="export-row"><button class="text-button" data-action="export">↓ Export backup</button><button class="text-button" data-action="csv">↓ Export results CSV</button></div><details class="report-section scoring-notes"><summary>Scoring notes</summary><p class="footnote">${sequence?"First-try accuracy includes recently seen prompts and requires a correct first answer without help. Median recall and the speed target use fresh, uninterrupted correct answers.":"Independent accuracy excludes recent exposure. Hints and reveals count as failures. Timing also excludes interruptions."} ${reportAnswerFormat() === "all" ? "Choose one answer format for comparable timing." : reportAnswerFormat() === "direct-recall" ? "Direct recall timing includes entering your answer." : "Multiple choice measures recognition; fast guesses can still be correct."}</p></details>`,
  );
}
function recentlyDeleted() {
  const deleted = [...(data.deletedSessions ?? [])].sort((a,b) => b.deletedAt-a.deletedAt);
  if (!deleted.length) return "";
  return `<details class="report-section deleted-history"><summary>Recently deleted (${deleted.length})</summary>${deleted.map(({session, attempts}) => `<div class="history-entry"><div class="deleted-session-info"><strong>${fmtDate(session.startedAt)} · ${new Date(session.startedAt).toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"})}</strong><span>${sessionDirectionName(session)} · ${formatName(formatOf(session))} · ${sessionLabel(session,attempts.length)}</span></div><button class="secondary restore-session" data-restore-session="${esc(session.id)}" ${active?"disabled":""}>Restore</button></div>`).join("")}</details>`;
}
function confirmRestoreSession(id: string) {
  if (active || storageConflict || storageProblem) return;
  const old = data;
  const candidate = validate(JSON.parse(JSON.stringify(data)));
  const session = candidate.deletedSessions?.find(d => d.session.id === id)?.session;
  if (!session || !restoreSession(candidate,id)) return;
  candidate.settings.statsPeriod = "all";
  data = candidate;
  if (!save()) {
    data = old;
    showDialog('<h2>Session not restored</h2><p>Storage could not be updated. The deleted session was retained for recovery.</p>');
    return;
  }
  filter = isSequence(session.mode) ? "sequence" : "all";
  if (isSequence(session.mode)) sequenceReportFormat = formatOf(session);
  else reportFormat = formatOf(session);
  period = "all";
  recent = [];
  lastExposure.clear();
  render();
}
function requestDeleteSession(id: string) {
  const session = data.sessions.find(s => s.id === id);
  if (!session || active || storageProblem) return;
  const count = data.attempts.filter(a => a.sessionId === id).length;
  showDialog(`<h2>Delete session?</h2><p>${esc(fmtDate(session.startedAt))} · ${count} answers</p><p>This excludes its answers from reports and rebuilds the review schedule. You can restore it from Recently deleted.</p><div class="dialog-actions"><button class="secondary" data-action="close-dialog">Cancel</button><button class="primary delete-confirm" data-confirm-delete="${esc(id)}">Delete session</button></div>`);
}
function confirmDeleteSession(id: string) {
  if (active || storageConflict || storageProblem) return;
  const old = data;
  const candidate = validate(JSON.parse(JSON.stringify(data)));
  if (!deleteSession(candidate, id)) return;
  data = candidate;
  if (!save()) {
    data = old;
    showDialog('<h2>Session not deleted</h2><p>Storage could not be updated. Your history was retained.</p>');
    return;
  }
  recent = [];
  lastExposure.clear();
  document.querySelector<HTMLDialogElement>('dialog')?.close();
  render();
}
function detail(position: number) {
  if(active)noteBrowsingExposure(position);
  const format = reportAnswerFormat();
  const attempts = filtered().filter((a) => a.position === position);
  showDialog(
    `<div class="eyebrow">POSITION ${position}</div><h2>${cardName(position)}</h2>${(
      (filter.startsWith("sequence") ? ["sequence-forward", "sequence-backward"] : ["card-number", "number-card"]) as Direction[]
    )
      .map((dir) => {
        const ss = summary(attempts.filter((a) => a.direction === dir)),
          m = format === "all" ? undefined : data.memory[key(position, dir,format)];
        const model = isSequence(dir) ? null : mappingModel(data.attempts,position,dir,data.settings.speedTarget,Date.now(),format === "all" ? undefined : format);
        return `<div class="detail-direction"><h3>${modeName(dir)}</h3><p>${ss.total} answers · ${ss.eligibleTotal ? ss.accuracy.toFixed(0) + "%" : "—"} independent · ${fmtTime(ss.medianMs)} median in selected period</p>${model ? `<div class="recall-detail"><strong>Current recall: ${model.category} · ${model.score.toFixed(0)}/100</strong><p>Last ${model.recent.eligibleTotal} eligible answers: ${model.recent.eligibleTotal ? model.recent.accuracy.toFixed(0)+"%" : "—"} independent · ${fmtTime(model.recent.medianMs)} median · ${model.recent.timedCount} timed</p><p>Lifetime: ${model.lifetime.eligibleTotal ? model.lifetime.accuracy.toFixed(0)+"%" : "—"} independent · ${fmtTime(model.lifetime.medianMs)} median · ${model.lifetime.timedCount} timed</p><p>${model.consistency} · recent P75 ${fmtTime(model.p75Ms)} · ${model.recentMisses} first misses · ${model.recentAssists} assisted</p><small>${model.confidence < 1 || model.timingConfidence < 1 ? "Still building evidence. " : ""}Automatic needs consistent recall within ${data.settings.speedTarget / 2}s; fast is within your ${data.settings.speedTarget}s target. Timing exclusions preserve raw history.</small></div>` : ""}<p class="muted">${format === "all" ? "Choose an answer format to see its review date." : m ? `Next review: ${m.due <= Date.now() ? "due now" : new Date(m.due).toLocaleString()}` : "Not practiced yet"}</p></div>`;
      })
      .join(
        "",
      )}<h3>Recent attempts</h3>${attemptList(attempts.slice(-15).reverse())}`,
  );
}
function attemptList(attempts: Attempt[]) {
  return `<div class="attempt-list">${attempts.map((a) => `<div><strong>${fmtDate(a.at)} · ${modeName(a.direction)} · ${formatName(formatOf(a))}</strong><span>${a.revealed ? "Revealed" : a.hint ? "Assisted" : a.firstCorrect ? "Correct first try" : `${a.wrong} wrong answer${a.wrong === 1 ? "" : "s"}`} · ${fmtTime(a.elapsedMs)}${a.interrupted ? " · interrupted" : ""}${a.recentExposure ? " · recent exposure" : ""}${a.finalResult ? ` · ${a.finalResult}${a.finalElapsedMs !== undefined ? ` after ${fmtTime(a.finalElapsedMs)}` : ""}` : " · final outcome not recorded"}${a.submissions?.some(s=>s.position!==a.position)?` · Entered: ${a.submissions.filter(s=>s.position!==a.position).map(s=>esc(a.direction==="card-number"?String(s.position):cardName(s.position))).join(", ")}`:""}${a.elapsedMs !== null && (a.elapsedMs > 120000 || a.elapsedMs <= 0) ? " · excluded from recall timing" : ""}</span></div>`).join("") || '<p class="muted">No attempts yet.</p>'}</div>`;
}
function settings() {
  chrome(
    `<section class="settings-panel"><label>Session length<select id="minutes">${[1, 3, 5, 10].map((n) => `<option value="${n}" ${data.settings.minutes === n ? "selected" : ""}>${n} minutes</option>`).join("")}</select></label><label>Speed target<select id="speed">${[2, 3, 5, 8, 10].map((n) => `<option value="${n}" ${data.settings.speedTarget === n ? "selected" : ""}>${n} seconds</option>`).join("")}</select></label><label class="toggle-row"><span>Prioritize slower recall</span><input id="adaptive-speed" type="checkbox" ${data.settings.speedAdaptive ? "checked" : ""}/></label></section><section class="settings-panel"><button class="secondary" data-action="learning-guide">How learning works</button></section><section class="settings-panel"><button class="primary" data-action="export">Export a backup ↓</button><label class="file-label">Restore from a backup<input type="file" id="import" accept="application/json,.json" ${active||storageConflict?"disabled":""}/></label></section><section class="settings-panel"><button class="primary" data-action="install">${installPrompt ? "Install app ↗" : "How to install ↗"}</button><p id="offline-status" class="muted">${navigator.onLine ? "Online" : "Offline"} · ${navigator.serviceWorker?.controller ? "Offline app ready" : "Offline setup available on the published site"}</p></section><p class="footnote">Independent practice companion for Juan Tamariz’s Mnemonica. Deckwise v0.3 · <a href="https://www.me.uk/cards/" target="_blank" rel="noopener">Card artwork: Adrian Kennard (CC0)</a>.</p>`,
  );
}
function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.style.display = "none";
  document.body.append(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 60000);
}
function exportBackup() {
  if (recoveryRaw !== null) {
    download("deckwise-recovery.json", recoveryRaw, "application/json");
    return;
  }
  download(
    `deckwise-${new Date().toISOString().slice(0, 10)}.json`,
    JSON.stringify(data, null, 2),
    "application/json",
  );
}
function csv() {
  const fields = [
    "at",
    "sessionId",
    "position",
    "card",
    "direction",
    "firstCorrect",
    "wrong",
    "hint",
    "revealed",
    "elapsedMs",
    "interrupted",
    "recentExposure",
    "answerFormat",
    "finalResult",
    "finalElapsedMs",
    "practiceKind",
    "submittedAnswers",
  ];
  download(
    "deckwise-results.csv",
    [
      fields.join(","),
      ...filtered().map((a) =>
        [
          new Date(a.at).toISOString(),
          a.sessionId,
          a.position,
          cardName(a.position),
          a.direction,
          a.firstCorrect,
          a.wrong,
          a.hint,
          a.revealed,
          a.elapsedMs ?? "",
          a.interrupted,
          a.recentExposure,
          formatOf(a),
          a.finalResult ?? "",
          a.finalElapsedMs ?? "",
          data.sessions.find(s=>s.id===a.sessionId)?.benchmark?"benchmark":data.sessions.find(s=>s.id===a.sessionId)?.focus?.kind??(data.sessions.find(s=>s.id===a.sessionId)?.focus?"focused-drill":isSequence(a.direction)?"sequence":"position"),
          a.submissions===undefined?"":JSON.stringify(a.submissions),
        ]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(","),
      ),
    ].join("\r\n"),
    "text/csv",
  );
}
function showDialog(body: string) {
  document.querySelector("dialog")?.remove();
  const dialog = document.createElement("dialog");
  dialog.innerHTML = `<button class="dialog-close" aria-label="Close dialog">×</button>${body}`;
  document.body.append(dialog);
  dialog
    .querySelector(".dialog-close")!
    .addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => dialog.remove());
  dialog.showModal();
  bind(dialog);
}
function setPracticePaused(next:boolean) {
  if(!active || storageConflict || paused===next)return;
  tick();
  paused=next;
  if(q && q.firstCorrect===null)q.interrupted=true;
  if(active.runTarget)active.elapsedMs=sessionElapsed;
  if(active.focus)active.focus.elapsedMs=sessionElapsed;
  if(active.benchmark)active.benchmark.elapsedMs=sessionElapsed;
  if(sessionTarget(active)!==undefined)save();
  lastTick=performance.now();
}
function route(next: View) {
  if(next===view)return;
  if(active && view==="practice")setPracticePaused(true);
  view=next;
  window.scrollTo(0,0);
  render();
}
function setStatsPeriod(next: "7" | "30" | "all") {
  period = next;
  data.settings.statsPeriod = next;
  save();
  render();
}
function bind(root: ParentNode = app) {
 root.querySelectorAll<HTMLElement>("[data-focus-sequence-scope]").forEach(b=>b.onclick=()=>{focusBothDirections=b.dataset.focusSequenceScope==="both";render();});
 root.querySelectorAll<HTMLElement>("[data-confirm-reveal]").forEach(b=>b.onclick=()=>{
  const id=b.dataset.confirmReveal;
  document.querySelector<HTMLDialogElement>("dialog")?.close();
  if(!storageConflict && active && q && q.id===id && !paused && !q.done)reveal();
 });
  root.querySelectorAll<HTMLElement>("[data-focus-size]").forEach(b=>b.onclick=()=>{data.settings.focusSize=Number(b.dataset.focusSize) as 5|6|8;save();render();});
  root.querySelectorAll<HTMLElement>("[data-recheck]").forEach(b=>b.onclick=()=>{
    const review=rechecks(data).find(r=>r.sourceId===b.dataset.recheck && r.stage===b.dataset.recheckStage);
    if(!review?.ready){render();return;}
    const mode:Mode=isSequence(review.mappings[0].direction)?review.mappings[0].direction:new Set(review.mappings.map(m=>m.direction)).size>1?"mixed":review.mappings[0].direction;
    start(mode,1,review.mappings,review.format,{kind:"recheck",passes:1,sourceSessionId:review.sourceId,recheckStage:review.stage});
  });
  root.querySelectorAll<HTMLElement>("[data-confusion]").forEach(b=>b.onclick=()=>{
    if(active)return;
    const {format,pairs}=selectedConfusions(),pair=pairs[Number(b.dataset.confusion)];if(!pair)return;
    start(pair.direction,1,pair.positions.map(position=>({position,direction:pair.direction})),format,{kind:"confusion"});
  });
  root.querySelectorAll<HTMLElement>("[data-practice-format]").forEach(b => b.onclick = () => {
    data.settings.answerFormat = b.dataset.practiceFormat as AnswerFormat;
    reportFormat = data.settings.answerFormat;
    save(); render();
  });
  root.querySelectorAll<HTMLElement>("[data-sequence-format]").forEach(b => b.onclick = () => {data.settings.sequenceAnswerFormat = b.dataset.sequenceFormat as AnswerFormat; sequenceReportFormat = data.settings.sequenceAnswerFormat; save(); render();});
  root.querySelectorAll<HTMLElement>("[data-report-format]").forEach(b => b.onclick = () => {if (filter.startsWith("sequence")) sequenceReportFormat = b.dataset.reportFormat as typeof sequenceReportFormat; else reportFormat = b.dataset.reportFormat as typeof reportFormat; render();});
  root.querySelectorAll<HTMLElement>("[data-digit]").forEach(b => b.onclick = () => changeRecallInput({type:"digit",value:b.dataset.digit!}));
  root.querySelectorAll<HTMLElement>("[data-rank]").forEach(b => b.onclick = () => changeRecallInput({type:"rank",value:b.dataset.rank!}));
  root.querySelectorAll<HTMLElement>("[data-suit]").forEach(b => b.onclick = () => changeRecallInput({type:"suit",value:b.dataset.suit!}));

  root.querySelector<HTMLSelectElement>("#card-sort")?.addEventListener("change", e => {cardSort = (e.target as HTMLSelectElement).value as CardSort; render();});
  root.querySelectorAll<HTMLElement>("[data-trend-period]").forEach(b=>b.onclick=()=>{trendPeriod=b.dataset.trendPeriod as typeof trendPeriod;render();});
  root.querySelectorAll<HTMLElement>("[data-stats-period]").forEach(b => b.onclick = () => setStatsPeriod(b.dataset.statsPeriod as typeof period));
  root.querySelectorAll<HTMLElement>("[data-stats-type]").forEach(b => b.onclick = () => {filter = b.dataset.statsType === "sequence" ? sequenceFilter : positionFilter; render();});
  root.querySelectorAll<HTMLElement>("[data-stats-direction]").forEach(b => b.onclick = () => {filter = b.dataset.statsDirection!; render();});
  root.querySelectorAll<HTMLElement>("[data-practice-type]").forEach(b=>b.onclick=()=>{practiceType=b.dataset.practiceType as typeof practiceType;render();});
  root.querySelectorAll<HTMLElement>("[data-minutes]").forEach(b=>b.onclick=()=>{data.settings.minutes=Number(b.dataset.minutes);save();render();});
  root.querySelectorAll<HTMLElement>("[data-sequence-start]").forEach(b=>b.onclick=()=>{sequenceStart=b.dataset.sequenceStart as typeof sequenceStart;saveUi();render();});
  root.querySelectorAll<HTMLElement>("[data-browse-position]").forEach(b=>b.onclick=()=>{deckIndex=Number(b.dataset.browsePosition)-1;deckMode="browse";window.scrollTo(0,0);render();});
  root.querySelectorAll<HTMLDetailsElement>("[data-disclosure]").forEach(d=>d.addEventListener("toggle",()=>{if(!d.isConnected)return;if(d.dataset.disclosure==="cards")cardsExpanded=d.open;
    else if(d.dataset.disclosure==="exercises")exercisesExpanded=d.open;
    else historyExpanded=d.open;
    saveUi();}));
  root.querySelectorAll<HTMLElement>("[data-practice-direction]").forEach(b => b.onclick = () => {if(active)return;practiceType="position";data.settings.mode = b.dataset.practiceDirection as Mode; if (reportFormat !== "all") data.settings.answerFormat = reportFormat; save(); route("practice");});
  root.querySelectorAll<HTMLElement>("[data-restore-session]").forEach(b => b.onclick = () => confirmRestoreSession(b.dataset.restoreSession!));
  root.querySelectorAll<HTMLElement>("[data-deck-mode]").forEach(b => b.onclick = () => {deckMode = b.dataset.deckMode as typeof deckMode; render();});
  root.querySelectorAll<HTMLElement>("[data-sequence-direction]").forEach(b => b.onclick = () => {sequenceDirection = b.dataset.sequenceDirection as SequenceDirection; render();});
  root.querySelector<HTMLSelectElement>("#sequence-start")?.addEventListener("change", e => {sequenceStart = (e.target as HTMLSelectElement).value as typeof sequenceStart; saveUi();});
  root.querySelectorAll<HTMLElement>('[data-delete-session]').forEach(b =>
    b.onclick = () => requestDeleteSession(b.dataset.deleteSession!));
  root.querySelectorAll<HTMLElement>('[data-confirm-delete]').forEach(b =>
    b.onclick = () => confirmDeleteSession(b.dataset.confirmDelete!));
  root
    .querySelectorAll<HTMLElement>("[data-view]")
    .forEach((b) => (b.onclick = () => { route(b.dataset.view as typeof view); }));
  root.querySelectorAll<HTMLElement>("[data-mode]").forEach(
    (b) =>
      (b.onclick = () => {
        data.settings.mode = b.dataset.mode as Mode;
        save();
        render();
      }),
  );
  root
    .querySelectorAll<HTMLElement>("[data-answer]")
    .forEach((b) => (b.onclick = () => answer(Number(b.dataset.answer))));
  root
    .querySelectorAll<HTMLElement>("[data-position]")
    .forEach((b) => (b.onclick = () => detail(Number(b.dataset.position))));
  root.querySelectorAll<HTMLElement>("[data-session]").forEach(
    (b) =>
      (b.onclick = () => {
        const session = data.sessions.find((s) => s.id === b.dataset.session)!;
        const detailAttempts = isSequence(session.mode) ? data.attempts : filtered();
        showDialog(
          `<div class="eyebrow">${fmtDate(session.startedAt)}</div>${session.runTarget ? runResults(session) : session.focus ? drillResults(session,data.attempts.filter(a=>a.sessionId===session.id)) : `<h2>${filter === "all"||filter==="sequence" ? sessionDirectionName(session) : modeName(filter as Direction)}</h2><p>${session.focus||session.benchmark?sessionLabel(session,data.attempts.filter(a=>a.sessionId===session.id).length):session.duration / 60000+"-minute session"} · ${formatName(formatOf(session))}</p>`}${attemptList(detailAttempts.filter((a) => a.sessionId === session.id).reverse())}<button class="text-button danger" data-delete-session="${esc(session.id)}" ${active?"disabled":""}>Delete session</button>`,
        );
      }),
  );
  root.querySelectorAll<HTMLElement>("[data-action]").forEach(
    (b) =>
      (b.onclick = (e) => {
        e.preventDefault();
        switch (b.dataset.action) {
          case "recall-submit":
            submitRecall(); break;
          case "recall-backspace":
            changeRecallInput({type:"backspace"}); break;
          case "recall-clear":
            changeRecallInput({type:"clear"}); break;
          case "close-dialog":
            document.querySelector<HTMLDialogElement>("dialog")?.close();
            break;
          case "home":
            route("deck");
            break;
          case "settings":
            route("settings");
            break;
          case "sequence-setup":
            practiceType="sequence";route("practice");break;
          case "position-setup":
            practiceType="position";route("practice");break;
          case "start-suggestion":
            startSuggestedPractice();break;
          case "drill-weakest":
            startFocus();break;
          case "learning-guide":
            showDialog(learningGuide());break;
          case "start-benchmark":
            start(data.settings.mode,1,undefined,formatOf(data.settings),undefined,benchmarkMappings(data.settings.mode));break;
          case "start-sequence":
            startSequence();
            break;
          case "start":
            start();
            break;
          case "next":
            if (!paused && q?.done) newQuestion();
            break;
          case "resume-session":
            if(!active || storageConflict)return;
            view="practice";
            window.scrollTo(0,0);
            setPracticePaused(false);
            render();
            break;
          case "pause":
            setPracticePaused(!paused);
            render();
            break;
          case "hint":
            if (q && !paused && !q.done) {
              tick();
              if (paused || !q) return;
              q.hint = true;
              if (q.position > 1) lastExposure.set(q.position - 1, Date.now());
              if (q.position < 52) lastExposure.set(q.position + 1, Date.now());
              persistAttempt();
              render();
            }
            break;
          case "reveal":
            confirmReveal();
            break;
          case "finish":
            finish();
            break;
          case "previous":
            goDeck(deckIndex - 1);
            break;
          case "following":
            goDeck(deckIndex + 1);
            break;
          case "export":
            exportBackup();
            break;
          case "csv":
            csv();
            break;
          case "more-history":
            historyLimit += 20;
            render();
            break;
          case "summary-practice":
            document.querySelector<HTMLDialogElement>("dialog")?.close();route("practice");break;
          case "summary-progress":
            document.querySelector<HTMLDialogElement>("dialog")?.close();
            route("progress");
            break;
          case "install":
            if (installPrompt) {
              installPrompt.prompt();
              installPrompt = null;
            } else
              showDialog(
                '<h2>Install Deckwise</h2><p><strong>iPhone / iPad:</strong> open this site in Safari, tap Share, then “Add to Home Screen.” Enable “Open as Web App” if shown.</p><p><strong>Android:</strong> open in Chrome and choose “Install app” or “Add to Home screen” from the menu.</p><p><strong>Desktop:</strong> use the install icon in Chrome or Edge’s address bar.</p><p class="muted">Visit once online and wait for “Offline app ready” before relying on offline practice.</p>',
              );
            break;

        }
      }),
  );
  root
    .querySelector<HTMLInputElement>("#jump")
    ?.addEventListener("input", (e) =>
      goDeck(Number((e.target as HTMLInputElement).value) - 1, true),
    );
  root
    .querySelector<HTMLSelectElement>("#minutes")
    ?.addEventListener("change", (e) => {
      data.settings.minutes = Number((e.target as HTMLSelectElement).value);
      save();
      render();
    });
  root
    .querySelector<HTMLSelectElement>("#speed")
    ?.addEventListener("change", (e) => {
      data.settings.speedTarget = Number((e.target as HTMLSelectElement).value);
      save();
    });
  root
    .querySelector<HTMLInputElement>("#adaptive-speed")
    ?.addEventListener("change", (e) => {
      data.settings.speedAdaptive = (e.target as HTMLInputElement).checked;
      save();
    });
  root
    .querySelector<HTMLInputElement>("#import")
    ?.addEventListener("change", async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (active || storageConflict || !file) return;
      try {
        if (file.size > 20000000)
          throw Error("Backup is too large (maximum 20 MB).");
        const candidate = validate(JSON.parse(await file.text()));
        if(active || storageConflict)return;
        if (
          confirm(
            `Restore ${candidate.attempts.length} answers and ${candidate.sessions.length} sessions? This replaces current progress.`,
          )
        ) {
          const old = data;
          data = candidate;
          if (!save()) {
            data = old;
            throw Error(
              "The backup could not be saved. Current progress was retained.",
            );
          }
          storageProblem = "";
          period = data.settings.statsPeriod ?? "7";
      reportFormat = formatOf(data.settings);
      sequenceReportFormat = data.settings.sequenceAnswerFormat ?? "multiple-choice";
          render();
        }
      } catch (err) {
        showDialog(
          `<h2>Backup not restored</h2><p>${esc(err instanceof Error ? err.message : "Invalid backup.")}</p>`,
        );
      }
    });
}
document.addEventListener("keydown", (e) => {
  if (
    document.querySelector("dialog[open]") ||
    ((e.key==="Enter" || e.key===" ") && (e.target as HTMLElement).closest?.("nav, .brand, .session-controls")) ||
    ["INPUT", "SELECT", "TEXTAREA"].includes((e.target as HTMLElement).tagName)
  )
    return;
  if (active && view==="practice" && !paused && q) {
    if (q.answerFormat === "direct-recall") {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Enter") {
        if (q.done) {e.preventDefault(); newQuestion();}
        else if (q.direction === "card-number") {e.preventDefault(); submitRecall();}
      }
      else if (q.direction === "card-number") {
        if (/^[0-9]$/.test(e.key)) {e.preventDefault(); changeRecallInput({type:"digit",value:e.key});}
        else if (e.key === "Backspace") {e.preventDefault(); changeRecallInput({type:"backspace"});}
        else if (e.key === "Escape") {e.preventDefault(); changeRecallInput({type:"clear"});}
      } else {
        const value = e.key.toUpperCase();
        if ("CDHS".includes(value) && value.length === 1) {e.preventDefault(); changeRecallInput({type:"suit",value});}
        else if (RANKS.includes(value) && value.length === 1) {e.preventDefault(); changeRecallInput({type:"rank",value});}
      }
      return;
    }
    if (/^[1-5]$/.test(e.key)) answer(q.options[Number(e.key) - 1]);
    if (e.key === "Enter" && q.done) newQuestion();
  }
});
window.addEventListener("beforeinstallprompt", (e: any) => {
  e.preventDefault();
  installPrompt = e;
  if (view === "settings") render();
});
window.addEventListener("online", () => {
  if (view === "settings") render();
});
window.addEventListener("offline", () => {
  if (view === "settings") render();
});
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  navigator.serviceWorker
    .register("/sw.js")
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      if (view === "settings") render();
    })
    .catch(() => {
      storageProblem =
        "Offline setup did not complete. Reload while online to try again.";
      render();
    });
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (view === "settings") render();
  });
}
render();
requestAnimationFrame(() => {window.scrollTo(0,restoredUi.scrollY); saveUi();});
