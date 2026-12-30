# Buydy agent

Trades your own IBKR live account, with real money, from your Mac or Windows PC.

It is not trying to beat the market. The goal is to outperform the major indexes overall, through opportunities backed by Buydy platform data. That is a goal, not a guarantee, and you can lose money.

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

## Set up

The agent page opens by itself:

1. Enter your IBKR live account (it starts with `U`). A paper account is refused.
2. Sign in to Buydy. Buydy issues a 3-month agent token and the agent saves it.

The trader starts by itself once both are done. Then use **Broker Login** to sign in to IBKR; the agent downloads and starts the IBKR gateway itself.

Updates are automatic: the agent checks for a new release every minute and applies it when the trader is idle.

## Start small

The agent places real orders. It starts with a small size, set in `~/.buydy-agent/data/.env` (Windows: `%LOCALAPPDATA%\buydy-agent\data\.env`):

- `AGENT_RISK_MAX_NOTIONAL_USD=1000`: the most it spends on each buy. With 5 positions open, that can add up to $5,000 or more.
- `AGENT_RISK_MAX_DAILY_LOSS_USD=100`: it stops buying for the day after this loss.
- `AGENT_RISK_MAX_OPEN_POSITIONS=5`: the most positions at once.

Raise them when you are ready, then Quit and start the agent again. Buydy's own limits stay the ceiling. Pause in the menu stops new trades at any time.

## Menu

The menu-bar (or tray) icon and the agent page show the same menu:

- **Buydy Login** connects the agent to your Buydy account. Once connected it shows **Buydy Logged In**. Its dot is the agent's status: green running, orange paused, updating or waiting for setup, red not running.
- **Broker Login** opens the IBKR gateway sign-in. Once signed in it shows **Broker Logged In** with a green dot.
- **Buydy Agent UI** opens the local agent page.
- **Buydy UI** opens Buydy.
- **Start** / **Pause** resumes or pauses the trader.
- **Quit** stops the agent until the next login.
- **Uninstall…** asks first, then stops the agent and the IBKR gateway and removes the agent, its model, its settings and logs, and the tools the installer added. Orders and positions at IBKR are not touched.
