import { statusPillStyles } from "@buydy/cl-status-pill";
import { transactionsStyles } from "../renderTransactions.js";
import { viewBarStyles } from "../viewBar.js";
import { controlsStyles } from "./controlsView.js";
import { holdingsStyles } from "./holdingsView.js";
import { performanceStyles } from "./performanceView.js";

/**
 * The trace page stylesheet, indented to sit inside `<style>` at four spaces.
 * The first line has no indent: the page template supplies it.
 */
export function traceStyles() {
  return `:root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body { margin: 0; background: #0c1117; color: #e7edf5; font: 14px/1.45 ui-sans-serif, system-ui, sans-serif; }
    main { padding: 8px 10px 16px; display: block; }
    .top { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; margin: 0 0 8px; }
    .top .agent-wrap { justify-self: end; }
    ${viewBarStyles()}
${statusPillStyles()}${controlsStyles()}    h1 { font-size: 18px; font-weight: 650; margin: 0; letter-spacing: -0.01em; }
    h2 { margin: 0; font-size: 13px; font-weight: 650; letter-spacing: 0.04em; text-transform: uppercase; color: #9aa8ba; }
    p.meta, .quiet { color: #8b98aa; margin: 0; }
    .board { border: 1px solid #263140; border-radius: 14px; background: #121820; }
    .board { padding: 14px 14px 8px; }
    .board-head { display: flex; justify-content: space-between; gap: 16px; align-items: baseline; margin-bottom: 10px; }
    .looking { margin: 0; color: #fff; font-size: 15px; }
    .board-group h3 { margin: 0 0 8px; font-size: 15px; font-weight: 650; color: #fff; }
    .cycle { margin: 0 0 10px; }
    .cycle-now { margin: 0 0 4px; color: #fff; font-size: 14px; }
    .cycle-elapsed { margin: 0 0 4px; color: #e6c07b; font-size: 13px; }
    .cycle-fact { margin: 0 0 6px; color: #c5d0de; font-size: 13px; }
    .cycle-lead { margin: 0; color: #fff; font-weight: 650; }
    .more-markets { margin-top: 4px; }
    .more-markets[hidden] { display: none; }
    .more-markets summary { cursor: pointer; color: #9ecbff; }
    .more-markets p { margin: 6px 0 0; color: #d5deea; }
    .run { margin: 0 0 12px; }
    .markets { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .mkt { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border: 1px solid #2a3646; background: #182230; border-radius: 999px; font-size: 13px; font-weight: 650; color: #d5deea; }
    .mkt svg { width: 14px; height: 14px; flex: none; }
    .mkt.prev svg { color: #7dcea0; }
    .mkt.now { color: #fff; border-color: #3d5c86; }
    .mkt.now svg { color: #7eb6ff; }
    .mkt.next svg { color: #e6c07b; }
    .mkt.all svg { color: #d5deea; }
    .mkt.shares { border: 0; background: transparent; padding: 0; color: #d5deea; }
    .run-line { margin: 0; color: #c5d0de; }
    .book { margin: 8px 0 12px; color: #fff; font-size: 15px; }
    .flat { margin: 4px 0 12px; }
    .flat-lead { margin: 0; color: #d5deea; }
    .flat-next { margin: 10px 0 0; color: #fff; font-size: 16px; font-weight: 650; }
    .flat-next span { display: block; margin-bottom: 2px; color: #9aa8ba; font-size: 11px; letter-spacing: 0.04em; text-transform: uppercase; }
    .flat-why { margin: 4px 0 0; color: #d5deea; }
    .flat-cands { margin: 10px 0 0; padding-left: 18px; color: #fff; }
    .flat-cands li { margin: 4px 0; }
    .flat-cands span { color: #9aa8ba; font-weight: 450; }
    .dropped { margin: 0 0 10px; color: #c5d0de; }
    .plan-box { border: 1px solid #263140; border-radius: 14px; background: #121820; padding: 14px; margin: 0 0 16px; }
    .plan-box.stocks { border-left: 2px solid #7dcea0; }
    .plan-box.etfs { border-left: 2px solid #5FA0FF; }
    .plan-box h3 { margin: 0 0 8px; font-size: 15px; font-weight: 650; color: #F8FAFC; }
    .plan-line.buy b { color: #7dcea0; }
    .plan-line.sell { color: #ffd0b0; }
    .plan-line.quiet { color: #8b98aa; }
    .count.good { color: #7dcea0; }
    .count.bad { color: #ffd0b0; }
    .count.even { color: #c5d0de; }
    .count.wait { color: #e6c07b; }
    .count-dot { color: #6d7b8d; }
    .rounds-h.good { color: #7dcea0; }
    .rounds-h.bad { color: #ffd0b0; }
    .rounds-h.even { color: #8b98aa; }
    .rounds-h.wait { color: #e6c07b; }
    table { width: 100%; border-collapse: collapse; }
    caption { text-align: left; font-weight: 650; padding: 0 0 8px; color: #d7e2f0; }
    th { text-align: left; font-size: 11px; letter-spacing: 0.04em; text-transform: uppercase; color: #8b98aa; font-weight: 600; padding: 0 8px 6px; border-bottom: 1px solid #2a3646; }
    td { padding: 8px; border-bottom: 1px solid #1d2733; vertical-align: top; }
    tr.empty td { color: #6d7b8d; }
    .rank { width: 28px; color: #8b98aa; font-variant-numeric: tabular-nums; }
    .sym { font-weight: 680; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .role { display: inline-block; margin-left: 8px; padding: 1px 8px; border-radius: 99px; background: #1c2633; color: #9aa8ba; font-size: 11px; letter-spacing: 0.03em; text-transform: uppercase; }
    .role.next { color: #b7ebc8; background: #173226; }
    .market { display: block; margin-top: 2px; color: #8b98aa; font-size: 12px; font-weight: 450; }
    .thesis { display: block; margin-top: 2px; color: #c5d0de; font-size: 12px; font-weight: 450; line-height: 1.35; }
    .plan-line { margin: 0 0 8px; color: #c5d0de; font-size: 13px; }
    .hold-fold { margin: 0 0 8px; }
    .hold-fold summary { cursor: pointer; color: #8b98aa; font-size: 13px; }
    .hold-fold p { margin: 6px 0 0; color: #8b98aa; font-size: 12px; line-height: 1.45; }
    .edge { display: block; color: #d5deea; font-size: 13px; line-height: 1.4; }
    .edge-line { display: block; }
    .edge-sub { display: block; margin-top: 2px; color: #9aa8ba; font-size: 12px; }
    .gate { display: inline-block; padding: 1px 8px; border-radius: 99px; font-size: 12px; background: #1c2633; color: #c5d0de; }
    .gate.ready { color: #b7ebc8; background: #173226; font-weight: 650; }
    .gate.wait { color: #e6c07b; background: #2a2416; }
    .gate.block { color: #ffd0b0; background: #3a241c; }
    .gate-cell .why { margin-top: 6px; }
    .seat-note { margin: 8px 0 0; color: #c5d0de; }
    .versus { margin-left: 6px; color: #c5d0de; }
    .reading { margin: 0 0 8px; color: #e6c07b; }
    .rounds-h { display: flex; align-items: center; gap: 6px; margin: 8px 0 0; color: #9aa8ba; font-size: 11px; letter-spacing: 0.04em; text-transform: uppercase; }
    .stand { display: inline-block; padding: 1px 8px; border-radius: 99px; font-size: 12px; background: #1c2633; color: #c5d0de; white-space: nowrap; }
    .stand.ahead { color: #b7ebc8; background: #173226; }
    .stand.behind { color: #ffd0b0; background: #3a241c; }
    .why summary { cursor: pointer; color: #d5deea; }
    .why summary:hover { color: #fff; }
    .compared { margin: 8px 0 0; padding-left: 18px; color: #c5d0de; }
    .compared li { margin: 5px 0; }
    .compared .metric-name { font-weight: 650; }
    .compared .hint { margin: 0 2px; }
    .compared li.good .metric-name { color: #7dcea0; }
    .compared li.bad .metric-name { color: #ffd0b0; }
    .compared li.even .metric-name { color: #d5deea; }
    .compared li.wait .metric-name { color: #e6c07b; }
    .compared .metric-vs { margin-left: 8px; color: #F8FAFC; font-weight: 650; font-variant-numeric: tabular-nums; }
    .layout { display: grid; grid-template-columns: minmax(0, 65fr) minmax(0, 35fr); gap: 16px; align-items: start; }
    .talk { border: 1px solid #263140; border-radius: 14px; background: #121820; padding: 14px; position: sticky; top: 12px; max-height: calc(100vh - 24px); overflow: auto; }
    .talk h2 { margin: 0 0 10px; color: #5FA0FF; }
    .turn { position: relative; margin: 0 0 12px; padding: 10px 12px; border: 1px solid #263140; border-radius: 10px; background: #0e141c; }
    .spent { position: absolute; top: 10px; right: 12px; z-index: 2; color: #8b98aa; font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .turn-top { margin: 0; padding-right: 4.5em; }
    .turn.ongoing { position: relative; border: 1px solid transparent; background: linear-gradient(#0e141c, #0e141c) padding-box, conic-gradient(from var(--spin), transparent 0deg, rgba(230, 192, 123, 0.05) 18deg, rgba(230, 192, 123, 0.28) 36deg, transparent 58deg, transparent 110deg, rgba(230, 192, 123, 0.04) 132deg, rgba(230, 192, 123, 0.2) 150deg, transparent 174deg, transparent 240deg, rgba(230, 192, 123, 0.05) 258deg, rgba(230, 192, 123, 0.22) 276deg, transparent 300deg, transparent 340deg, rgba(230, 192, 123, 0.1) 352deg, transparent 360deg) border-box; animation: talk-spin 6s linear infinite; }
    @property --spin { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
    .turn.arrive { animation: talk-arrive 0.45s ease; }
    .now-dot { display: inline-block; width: 7px; height: 7px; margin-right: 6px; border-radius: 99px; background: #e6c07b; vertical-align: 1px; animation: talk-dot 2.4s ease-in-out infinite; }
    .turn.ongoing .spent { color: #e6c07b; }
    .writing { margin: 0; color: #e6c07b; font-weight: 650; }
    .ongoing-note { margin: 4px 0 0; color: #c5d0de; font-size: 13px; }
    @keyframes talk-arrive { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
    @keyframes talk-dot { 0%, 100% { opacity: 0.35; } 50% { opacity: 1; } }
    @keyframes talk-spin { to { --spin: 360deg; } }
    @media (prefers-reduced-motion: reduce) {
      .turn.arrive, .now-dot, .turn.ongoing, .tool-mark.ongoing { animation: none; }
    }
    .turn time { color: #8b98aa; font-size: 12px; font-variant-numeric: tabular-nums; }
    .turn pre { white-space: pre-wrap; margin: 6px 0 0; font: 13px/1.5 ui-sans-serif, system-ui, sans-serif; }
    .think-fold { margin-top: 8px; }
    .think-fold summary { display: flex; align-items: center; gap: 6px; width: fit-content; cursor: pointer; list-style: none; }
    .think-fold summary::-webkit-details-marker { display: none; }
    .think-fold summary::before { content: ""; width: 0; height: 0; border-top: 4px solid transparent; border-bottom: 4px solid transparent; border-left: 5px solid #e6c07b; }
    .think-fold[open] summary::before { border-left: 4px solid transparent; border-right: 4px solid transparent; border-top: 5px solid #e6c07b; border-bottom: 0; }
    .think-label { color: #e6c07b; font-size: 11px; font-weight: 650; letter-spacing: 0.04em; text-transform: uppercase; }
    .said dt { display: flex; align-items: center; gap: 6px; margin: 0 0 2px; color: #8b98aa; font-size: 11px; font-weight: 650; letter-spacing: 0.04em; text-transform: uppercase; }
    .hint { display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; padding: 0; border: 1px solid #3d5c86; border-radius: 99px; background: transparent; color: #7eb6ff; font: italic 700 10px/1 ui-sans-serif, system-ui, sans-serif; text-transform: none; letter-spacing: 0; cursor: help; }
    .hint:hover, .hint:focus-visible { color: #F8FAFC; border-color: #5FA0FF; background: rgba(36, 91, 255, 0.28); outline: none; }
    .hint-tip { position: fixed; z-index: 30; max-width: 320px; padding: 8px 10px; border: 1px solid #3d5c86; border-radius: 10px; background: #182230; color: #F8FAFC; font: 13px/1.45 ui-sans-serif, system-ui, sans-serif; letter-spacing: 0; text-transform: none; white-space: pre-line; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4); pointer-events: none; }
    .hint-tip[hidden] { display: none; }
    .think { color: #d5deea; background: rgba(230, 192, 123, 0.08); border-left: 2px solid #e6c07b; padding: 8px 10px; border-radius: 0 8px 8px 0; }
    .reply { color: #F8FAFC; }
    .said { margin: 8px 0 0; }
    .said div { padding: 6px 0; border-top: 1px solid #1d2733; }
    .said div:first-child { border-top: 0; padding-top: 0; }
    .plan-miss { display: block; margin-top: 4px; color: #8b98aa; font-size: 12px; font-weight: 450; }
    .said .plan dt { color: #7dcea0; }
    .said .verdict { margin-top: 6px; padding: 8px 10px; border: 0; border-radius: 8px; }
    .said .verdict.good { background: #173226; }
    .said .verdict.bad { background: #3a241c; }
    .said .verdict.wait { background: #2a2416; }
    .said .verdict.tool { background: rgba(36, 91, 255, 0.18); }
    .said .verdict dd { font-weight: 650; }
    .tok-sym { color: #F8FAFC; font-weight: 650; }
    .tok-good { color: #7dcea0; }
    .tok-bad { color: #ffd0b0; }
    .tok-wait { color: #e6c07b; }
    .tok-tool { color: #5FA0FF; }
    .turn-err { color: #ffb4b4; }
    .beat { margin: 0 0 12px; }
    .beat .turn { margin: 0 0 8px 6px; }
    .beat .tool-mark { margin: 0 0 8px 0; }
    .turn-fold summary { display: flex; align-items: center; gap: 8px; padding-left: 2px; cursor: pointer; list-style: none; }
    .turn-fold summary::-webkit-details-marker { display: none; }
    .turn-fold summary::before { content: ""; width: 0; height: 0; border-top: 4px solid transparent; border-bottom: 4px solid transparent; border-left: 5px solid #8b98aa; }
    .turn-fold[open] summary::before { border-left: 4px solid transparent; border-right: 4px solid transparent; border-top: 5px solid #8b98aa; border-bottom: 0; }
    .tool-mark { display: inline-flex; align-items: center; gap: 6px; margin: 0 0 8px; padding: 2px 8px 2px 10px; border-radius: 99px; background: rgba(36, 91, 255, 0.18); border: 1px solid rgba(95, 160, 255, 0.35); color: #5FA0FF; font-size: 12px; font-weight: 650; cursor: pointer; transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease; }
    .tool-mark:hover { background: rgba(36, 91, 255, 0.32); border-color: rgba(158, 203, 255, 0.75); color: #e7f1ff; box-shadow: 0 0 0 1px rgba(158, 203, 255, 0.35); }
    .tool-mark .hint { cursor: help; }
    .tool-mark.ongoing { border: 1px solid transparent; background: linear-gradient(#152033, #152033) padding-box, conic-gradient(from var(--spin), transparent 0deg, rgba(95, 160, 255, 0.06) 18deg, rgba(95, 160, 255, 0.32) 36deg, transparent 58deg, transparent 110deg, rgba(95, 160, 255, 0.05) 132deg, rgba(95, 160, 255, 0.24) 150deg, transparent 174deg, transparent 240deg, rgba(95, 160, 255, 0.06) 258deg, rgba(95, 160, 255, 0.28) 276deg, transparent 300deg, transparent 340deg, rgba(95, 160, 255, 0.1) 352deg, transparent 360deg) border-box; animation: talk-spin 6s linear infinite; }
    .tool-mark .hint { width: 13px; height: 13px; border-color: rgba(158, 203, 255, 0.55); color: #c5ddff; background: transparent; }
    .link-arrow { display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; margin-left: 2px; padding: 0; border: 0; background: transparent; color: #9ecbff; pointer-events: none; }
    .link-arrow::before { content: ""; border-left: 4px solid transparent; border-right: 4px solid transparent; border-bottom: 5px solid currentColor; }
    .tool-mark:hover .link-arrow { color: #fff; }
    .beat:has(.turn-fold:not([open])) .link-arrow::before { border-left: 5px solid currentColor; border-right: 0; border-bottom: 4px solid transparent; border-top: 4px solid transparent; }
    .timeline { border: 1px solid #263140; border-radius: 14px; background: #121820; padding: 14px; margin: 0 0 16px; }
    .tl { list-style: none; margin: 0; padding: 0; }
    .tl li { padding: 8px 0 8px 10px; border-top: 1px solid #1d2733; }
    .tl li:first-child { border-top: 0; padding-top: 0; }
    .tl li.now { border-left: 2px solid #7dcea0; }
    .tl li.soon { border-left: 2px solid #e6c07b; }
    .tl li.later { border-left: 2px solid #5FA0FF; }
    .tl-line { margin: 0; display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: baseline; }
    .tl-kind { font-size: 12px; font-weight: 650; letter-spacing: 0.04em; text-transform: uppercase; }
    .tl li.now .tl-kind { color: #7dcea0; }
    .tl li.soon .tl-kind { color: #e6c07b; }
    .tl li.later .tl-kind { color: #5FA0FF; }
    .tl-clock { color: #d5deea; font-variant-numeric: tabular-nums; }
    .tl-timer { font-size: 12px; font-weight: 650; font-variant-numeric: tabular-nums; padding: 1px 8px; border-radius: 99px; white-space: nowrap; }
    .tl li.now .tl-timer { color: #b7ebc8; background: #173226; }
    .tl li.soon .tl-timer { color: #e6c07b; background: #2a2416; }
    .tl li.later .tl-timer { color: #9ecbff; background: #152033; }
    .tl-span { color: #8b98aa; font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .tl-change { color: #8b98aa; }
    .tl-title { color: #F8FAFC; font-weight: 650; }
    .tl-venues { margin-top: 4px; }
    .tl-venues .tl-places { color: #d5deea; display: flex; flex-wrap: wrap; gap: 6px 8px; }
    .tl-venues .tl-venue { padding: 2px 8px; border: 1px solid #263140; border-radius: 99px; background: #161e29; }
    .tl-in, .tl-out { font-size: 11px; font-weight: 650; font-variant-numeric: tabular-nums; padding: 0 5px; border-radius: 6px; }
    .tl-in { color: #b7ebc8; background: #173226; }
    .tl-out { color: #f2a7a7; background: #3a1d22; }
    .tl-venue { white-space: nowrap; }
    .tl-flag { margin-right: 3px; }
    .tl-code { color: #8b98aa; font-size: 12px; }
    .tl-more { margin-top: 8px; }
    .tl-more summary { cursor: pointer; color: #5FA0FF; font-size: 13px; font-weight: 650; }
    .tl-more summary .open { display: none; }
    .tl-more[open] summary .shut { display: none; }
    .tl-more[open] summary .open { display: inline; }
    .tl-more .tl { margin-top: 8px; }
    .panel-head { display: flex; justify-content: space-between; gap: 12px; align-items: baseline; margin-bottom: 10px; }
    .panel-head p { margin: 0; color: #8b98aa; font-size: 12px; }
    .clock-line { display: flex; align-items: center; justify-content: flex-end; gap: 6px; }
    ${transactionsStyles()}
    ${holdingsStyles()}
    ${performanceStyles()}
    @media (max-width: 980px) {
      .layout { grid-template-columns: 1fr; }
      .talk { position: static; max-height: none; }
    }`;
}
