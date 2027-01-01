// Single job: the frozen-agent notice above every tab of the agent page. Once the free months end
// and nothing is paid, Buydy refuses the agent's token and the trader places no new orders. The
// page itself keeps working from the files on this computer, so the notice says what stopped, what
// stays, and where to pay.

export function accessNoticeStyles() {
  return `
    .access-notice { margin: 0 0 12px; padding: 14px 16px; border: 1px solid #8a6a1f; border-radius: 10px; background: #2a2212; color: #f4e3b5; font-size: 14px; line-height: 1.5; }
    .access-notice[hidden] { display: none; }
    .access-notice h2 { margin: 0 0 4px; font-size: 16px; color: #fff3d6; }
    .access-notice p { margin: 4px 0; }
    .access-notice a, .access-notice button { display: inline-block; margin: 8px 8px 0 0; padding: 8px 14px; border: 0; border-radius: 8px; background: #2f6bff; color: #fff; font: inherit; font-weight: 650; text-decoration: none; cursor: pointer; }
    .access-notice button { background: #3a3120; color: #fff3d6; }
    .access-notice button[hidden] { display: none; }
  `;
}

/** Hidden until the page script learns from `/api/access` that the free months have ended. */
export function renderAccessNotice() {
  return `<section class="access-notice" data-access-notice hidden role="status">
      <h2>Your agent is frozen</h2>
      <p data-access-why>Your 3 free months of Buydy Agent have ended. The agent places no new orders until you pay.</p>
      <p>Everything here stays as it is: your portfolio, positions, orders and history. While it is frozen, the agent does not watch or sell your open positions. You can still manage them yourself in Interactive Brokers.</p>
      <a data-access-pay href="https://app.buydy.co/agent-token" target="_blank" rel="noopener noreferrer">Pay to resume the agent</a>
      <button type="button" data-access-plan hidden>See your results and plans</button>
    </section>`;
}

/** Ask the local server each minute. It answers from its own Buydy check, so this costs nothing. */
export const ACCESS_NOTICE_CLIENT_SCRIPT = `async function refreshAccessNotice() {
      const notice = document.querySelector('[data-access-notice]');
      if (!notice) return;
      try {
        const res = await fetch('/api/access', { cache: 'no-store' });
        if (!res.ok) return;
        const access = await res.json();
        notice.hidden = access.ended !== true;
        if (access.state === 'past_due') {
          notice.querySelector('[data-access-why]').textContent =
            'Your Buydy Agent payment did not go through. The agent places no new orders until it does.';
          notice.querySelector('[data-access-pay]').textContent = 'Update your card';
        }
        const pay = notice.querySelector('[data-access-pay]');
        if (pay && typeof access.payUrl === 'string' && access.payUrl.startsWith('https://')) {
          pay.href = access.payUrl;
        }
      } catch (e) {}
    }
    refreshAccessNotice();
    setInterval(refreshAccessNotice, 60000);
    // Opens the Plan tab (real results and the plan prices); the plan script shows the button.
    document.body.addEventListener('click', (event) => {
      if (!(event.target.closest && event.target.closest('[data-access-plan]'))) return;
      const planTab = document.querySelector('.view-bar [data-view="plan"]');
      if (planTab) planTab.click();
    });`;
