# Buydy agent

`yarn start` runs paper trading on this computer. It does not open an SSH tunnel, and it does not connect to a private database server.

Real money is a separate step. Leave `AGENT_PROFILE=paper` until you intend to trade a live account. The live profile still has to pass the trading gate in your `.env`. This repository does not place that trade for you.

## Start

1. Install Node.js 24 or newer, then run `corepack enable`.
2. Install MongoDB and start it so `mongodb://127.0.0.1:27017` answers.
3. Clone this repository and install:

```bash
git clone https://github.com/khenlevy/buydy-agent.git
cd buydy-agent
yarn install
cp .env.example .env
```

4. Edit `.env`. Set `STOCKS_API_URL` to the https address Buydy gave you, and set `STOCKS_AGENT_SERVICE_TOKEN`. For the paper profile, set `IBKR_ACCOUNT_ID` to your IBKR paper account (it starts with DU or DF).
5. Run `yarn start`.

The first start checks Node, Mongo, the API address, and the token. Then it installs Ollama if needed, pulls `qwen3.5:9b` if it is missing, and starts the trader and the trace page. Ollama and IBKR stay on 127.0.0.1.

`npm install` of this repository is not supported. Use the git checkout and Yarn.
