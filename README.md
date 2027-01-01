# Buydy agent

Trades your own IBKR live account, with real money, from your own computer.

It is not trying to beat the market. The goal is to outperform the major indexes overall, through opportunities backed by Buydy platform data. That is a goal, not a guarantee, and you can lose money.

The agent is free for 3 months from when it first connects to Buydy. After that it needs a paid plan to place new orders. Buydy's research tools stay free.

## Install

One line installs everything the agent needs (Node.js, Ollama and its model), the agent itself, and starts it at login.

**Mac (Apple silicon)**, in Terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/khenlevy/buydy-agent/main/install.sh | bash
```

**Windows**, in PowerShell:

```powershell
irm https://raw.githubusercontent.com/khenlevy/buydy-agent/main/install.ps1 | iex
```

The installer downloads a prebuilt release, checks its checksum, and installs it in `~/.buydy-agent` (Windows: `%LOCALAPPDATA%\buydy-agent`). Run it again at any time; it skips what is there and keeps your settings.

## Your IBKR account

- Open a brand new IBKR Pro account for the agent, please with [our referral link](https://ibkr.com/referral/dariya459). IBKR may pay us a fee when you do, which helps us improve Buydy and adds no cost for you.
- Start with a small amount you can afford to lose. Choose a cash account, so the agent can only spend money you put in.
- It is your account. Buydy cannot sign in to it, trade from its servers, or withdraw money. The agent on your computer only places buy and sell orders on your behalf.
- IBKR may ask how you use its API. If you run the agent alone, the true answers are: orders are generated and submitted by an automated system, the software is Buydy Agent, and an individual manages it.

## Set up

The same window guides you through three steps, and opens each sign-in in your browser:

1. **Sign in to Buydy**, or create a free account. Buydy issues a 3-month agent token and the agent saves it.
2. **Type your IBKR live account number.** It starts with `U`. A paper account is refused.
3. **Sign in to IBKR.** Localhost means "this computer": IBKR's own program shows its sign-in page from your computer, so the address starts with `https://localhost:5055`. Your browser may show a certificate warning. Continue only if the address starts that way. Buydy never sees your IBKR password.

The trader starts by itself once these are done. You can skip a step and finish it later from the Buydy menu or the agent page. IBKR asks you to sign in again each day, with **Broker Login** in the menu.

Updates are automatic: the agent checks for a new release every minute and applies it when the trader is idle.

## Limits

The agent places real orders, and its size scales with your account:

- Each buy is up to 5% of the account, and one name is up to 10%.
- It holds up to 40 positions and can invest all available cash. About 1% stays for fees and currency conversion.
- It stops buying for the day after a 3% loss, and stops buying after an 8% fall from the account's peak.
- Every buy needs a stop-loss.

To start smaller, add any of these to `~/.buydy-agent/data/.env` (Windows: `%LOCALAPPDATA%\buydy-agent\data\.env`), then Quit and start the agent again:

- `AGENT_RISK_MAX_NOTIONAL_USD=1000`: the most it spends on each buy.
- `AGENT_RISK_MAX_OPEN_POSITIONS=5`: the most positions at once.
- `AGENT_RISK_MAX_DEPLOYED_PCT=50`: the most of the account it invests, in percent.
- `AGENT_RISK_MAX_DAILY_LOSS_USD=100`: it stops buying for the day after this loss.

These can lower the limits above, not raise them. Pause in the menu stops new trades at any time.

## Menu

The menu-bar (or tray) icon and the agent page show the same menu:

- **Buydy Login** connects the agent to your Buydy account. Once connected it shows **Buydy Logged In**. Its dot is the agent's status: green running, orange paused, updating or waiting for setup, red not running.
- **Broker Login** opens the IBKR gateway sign-in. Once signed in it shows **Broker Logged In** with a green dot.
- **Buydy Agent UI** opens the local agent page.
- **Buydy UI** opens Buydy.
- **Start** / **Pause** resumes or pauses the trader.
- **Quit** stops the agent until the next login.
- **Uninstall…** asks first, then stops the agent and the IBKR gateway and removes the agent, its model, its settings and logs, and the tools the installer added. Orders and positions at IBKR are not touched.
