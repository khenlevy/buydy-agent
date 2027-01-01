import { renderTransactions } from "../renderTransactions.js";
import { renderViewBar } from "../viewBar.js";
import { currentWindow } from "./accountView.js";
import {
  ACCESS_NOTICE_CLIENT_SCRIPT,
  accessNoticeStyles,
  renderAccessNotice,
} from "./accessNotice.js";
import { renderBoard } from "./boardView.js";
import { renderConversation } from "./conversation.js";
import { CONTROLS_CLIENT_SCRIPT, renderControlsSlot } from "./controlsView.js";
import { renderExchangeTimeline } from "./exchangeTimeline.js";
import { PORTFOLIO_CLIENT_SCRIPT } from "./portfolioClientScript.js";
import { PLAN_CLIENT_SCRIPT, planStyles } from "./planView.js";
import { renderPortfolio } from "./portfolioView.js";
import { renderRunIndicator } from "./runIndicator.js";
import { TRACE_CLIENT_SCRIPT } from "./traceClientScript.js";
import { findLiveCard } from "./traceRecords.js";
import { traceStyles } from "./traceStyles.js";

/**
 * The whole trace.html document.
 *
 * @param {{ logDir: string, cards: object[], picks: object|null, book: object|null, records: object[] }} input
 *   `cards` newest first.
 */
export function renderTracePage({ logDir, cards, picks, book, records }) {
  const window = currentWindow(records);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Buydy agent</title>
  <style>
    ${traceStyles()}
    ${accessNoticeStyles()}
    ${planStyles()}
  </style>
</head>
<body>
  <main>
    <div class="top">
      <div></div>
      ${renderViewBar(
        [
          { id: "agent", label: "Agent" },
          { id: "portfolio", label: "Portfolio" },
          // Shown once the page's server answers `/api/plan`.
          { id: "plan", label: "Plan", hidden: true },
          // A client install's server fills the Status view and the page script shows this tab.
          { id: "status", label: "Status", hidden: true },
        ],
        "agent"
      )}
      ${renderRunIndicator(cards[0])}
    </div>
    ${renderAccessNotice()}
    <div data-panel="agent">
      <div class="layout">
        <div>
          ${renderExchangeTimeline()}
          ${renderBoard(cards, picks, book, records, window)}
          ${renderTransactions(logDir, { records, window })}
        </div>
        ${renderConversation(findLiveCard(cards) || cards[0])}
      </div>
    </div>
    <div data-panel="portfolio" hidden>
      ${renderPortfolio(logDir, book)}
    </div>
    <div data-panel="plan" hidden>
      <div data-plan></div>
    </div>
    <div data-panel="status" hidden>
      ${renderControlsSlot()}
    </div>
  </main>
  <script>
    ${TRACE_CLIENT_SCRIPT}
    ${PORTFOLIO_CLIENT_SCRIPT}
    ${CONTROLS_CLIENT_SCRIPT}
    ${ACCESS_NOTICE_CLIENT_SCRIPT}
    ${PLAN_CLIENT_SCRIPT}
  </script>
</body>
</html>`;
}
