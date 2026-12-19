import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderStatusPill, statusPillStyles } from "../../src/statusPill.js";

describe("status pill", () => {
  it("renders the dot, the label, and the hover detail", () => {
    const html = renderStatusPill({
      tone: "quiet",
      label: "agent stopped",
      detail: "This is how the last pass ended.",
    });
    assert.match(html, /class="agent-state quiet"/);
    assert.match(html, /<i><\/i>agent stopped/);
    assert.match(html, /This is how the last pass ended\./);
  });

  it("escapes the label", () => {
    const html = renderStatusPill({ label: "a < b & c" });
    assert.match(html, /a &lt; b &amp; c/);
  });

  it("puts each tooltip line in its own span", () => {
    const html = renderStatusPill({
      tone: "on",
      label: "Reading 0317.HK",
      lines: ["Preparing and analyzing 0317.HK.", "HK · Hong Kong · Asia"],
    });
    assert.match(html, /<span>Preparing and analyzing 0317\.HK\.<\/span>/);
    assert.match(html, /<span>HK · Hong Kong · Asia<\/span>/);
  });

  it("blinks the running dot and centers the tooltip on the pill", () => {
    const css = statusPillStyles();
    assert.match(css, /\.agent-state\.on i, \.agent-state\.good i/);
    assert.match(css, /agent-dot-blink/);
    assert.match(css, /top: calc\(100% \+ 8px\)/);
  });
});
