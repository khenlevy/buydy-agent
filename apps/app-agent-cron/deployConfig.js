/**
 * Local Mac install of `@buydy/app-agent-cron`: a zero-inbound `launchd` daemon plus
 * loopback Ollama (`127.0.0.1:11434`). The agent runs only on this Mac; there is no server
 * target. Trading settings and risk brakes live per profile in @buydy/se-agent-profile.
 */
export const localMacDeployConfig = Object.freeze({
  target: "local-mac",
  ollamaServiceLabel: "co.buydy.local.ollama",
  ollamaBindHost: "127.0.0.1:11434",
  defaultModel: "qwen3.5:9b",
  scheduleIntervalMinutes: 240,
});

/** Agent-home `.env.*` keys merged into local Mac agent runtime + launchd (see `hydrateAgentConfigEnv`). */
export const localMacAgentEnvForwardKeys = Object.freeze([
  "AGENT_PROFILE",
  "AGENT_ENV_PROFILE",
  "STOCKS_AGENT_SERVICE_TOKEN",
  "AGENT_LLM_MODEL",
  "AGENT_LLM_FALLBACK_PROVIDER",
  "AGENT_LLM_FALLBACK_MODEL",
  "AGENT_PLAYBOOK_ID",
  "AGENT_RISK_MAX_NOTIONAL_USD",
  "AGENT_RISK_MAX_DEPLOYED_PCT",
  "AGENT_RISK_FIRST_ADD_PCT",
  "AGENT_RISK_MAX_POSITION_WEIGHT_PCT",
  "AGENT_RISK_MAX_SLIPPAGE_PCT",
  "AGENT_RISK_REQUIRE_STOP_LOSS",
  "AGENT_RISK_REQUIRE_THESIS",
  "AGENT_RISK_ALLOWED_EXCHANGES",
  "AGENT_RISK_RESERVED_CASH_PCT",
  "AGENT_RISK_MAX_OPEN_POSITIONS",
  "AGENT_RISK_MAX_DAILY_LOSS_USD",
  "AGENT_RISK_MAX_DAILY_LOSS_PCT",
  "AGENT_RISK_MAX_DRAWDOWN_PCT",
  "AGENT_SCHEDULE_INTERVAL_MINUTES",
  "IBKR_GATEWAY_URL",
  "IBKR_ACCOUNT_ID",
  "IBKR_TRADING_MODE",
  "IBKR_ALLOW_REMOTE_HOST",
  "IBKR_ALLOWED_HOSTS",
  "IBKR_TIMEOUT_MS",
  "BYBIT_API_KEY",
  "BYBIT_API_SECRET",
  "BYBIT_API_BASE_URL",
  "BYBIT_TRADING_MODE",
  "BYBIT_ACCOUNT_TYPE",
  "BYBIT_QUOTE_COIN",
]);
