# Buydy agent

Trades your own IBKR live account, with real money, from this computer. One command starts the local page, the trader, and the menu-bar icon.

## Start

1. On macOS or Windows, install Node.js 24, MongoDB, and Ollama with `qwen3.5:9b`.
2. Start the IBKR Client Portal Gateway on `https://localhost:5055`.
3. Clone, install, and start:

```bash
git clone https://github.com/khenlevy/buydy-agent.git
cd buydy-agent
yarn install
cp .env.example .env
```

4. In `.env`, set `IBKR_ACCOUNT_ID` to your IBKR live account (it starts with `U`). A paper account is refused.
5. Run `yarn start`.

The first start installs the agent into a stable home and keeps `.env` and logs there. Later starts reuse that home. After a push to this repository, a running agent checks for the new release every minute and applies it when the trader is idle.

## Start small

The agent places real orders. It starts with a small size, set in `.env`:

- `AGENT_RISK_MAX_NOTIONAL_USD=1000`: the most it holds in total.
- `AGENT_RISK_MAX_DAILY_LOSS_USD=100`: it stops buying for the day after this loss.
- `AGENT_RISK_MAX_OPEN_POSITIONS=5`: the most positions at once.

Raise them in `.env` when you are ready, then quit and run `yarn start` again. Buydy's own limits stay the ceiling. Pause in the menu stops new trades at any time.

The browser opens the local agent page and Buydy registration. Create an account or sign in. Buydy issues a 3-month agent token and the local agent saves it.

## Menu

The menu-bar (or tray) icon and the agent page show the same menu:

- **Buydy Login** connects the agent to your Buydy account. Once connected it shows **Buydy Logged In**. Its dot is the agent's status: green running, orange paused or updating, red not running.
- **Broker Login** opens the IBKR gateway sign-in. Once signed in it shows **Broker Logged In** with a green dot.
- **Buydy Agent UI** opens the local agent page.
- **Buydy UI** opens Buydy.
- **Start** / **Pause** resumes or pauses the trader.
- **Quit** stops the agent.

Leave the terminal open while the agent runs. `yarn start` is the only start command.
