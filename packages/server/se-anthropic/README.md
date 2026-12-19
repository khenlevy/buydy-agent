# @buydy/se-anthropic

Low-level **Anthropic Messages API** client for Buydy server jobs and packages.

> Package folder: `se-anthropic` (correct spelling). Used by `@buydy/se-content`, disclosure PDF vision, and scanner jobs.

## Environment

| Variable | Required | Default |
|----------|----------|---------|
| `ANTHROPIC_API_KEY` | yes | — |
| `ANTHROPIC_LLM_MODEL` | no | `claude-haiku-4-5` |

```bash
# .env
ANTHROPIC_API_KEY=sk-ant-...
ANTHROPIC_LLM_MODEL=claude-haiku-4-5
```

## Usage

```js
import {
  completeMarkdownFromAnthropic,
  completeAnthropicText,
  isAnthropicConfigured,
  resolveAnthropicConfig,
} from '@buydy/se-anthropic';

if (!isAnthropicConfigured()) throw new Error('missing key');

const markdown = await completeMarkdownFromAnthropic({
  systemPrompt: 'You are a financial writer…',
  userPrompt: 'Write about…',
  maxTokens: 1200,
});
```

Prefer **`@buydy/se-content`** for blog-specific prompts and `article.md` assembly — it calls this package internally.

## Exports

| Export | Purpose |
|--------|---------|
| `completeMarkdownFromAnthropic()` | System + user prompt → markdown text |
| `completeAnthropicText()` | Raw API call (apiKey + model explicit) |
| `completeAnthropicMessages()` | Multi-turn Messages API with optional tools |
| `resolveAnthropicConfig()` | Read env |
| `isAnthropicConfigured()` | Boolean guard for jobs |
| `ANTHROPIC_DEFAULT_MODEL` | `claude-haiku-4-5` |
