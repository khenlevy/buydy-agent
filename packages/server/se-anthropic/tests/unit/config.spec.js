import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ANTHROPIC_DEFAULT_MODEL,
  isAnthropicConfigured,
  resolveAnthropicConfig,
} from '../../src/config.js';

describe('se-anthropic config', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('resolveAnthropicConfig uses ANTHROPIC_LLM_MODEL with default fallback', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test');
    vi.stubEnv('ANTHROPIC_LLM_MODEL', 'claude-haiku-4-5');
    expect(resolveAnthropicConfig()).toEqual({
      apiKey: 'sk-ant-test',
      model: 'claude-haiku-4-5',
    });
  });

  it('defaults model to claude-haiku-4-5 when ANTHROPIC_LLM_MODEL unset', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test');
    delete process.env.ANTHROPIC_LLM_MODEL;
    expect(resolveAnthropicConfig().model).toBe(ANTHROPIC_DEFAULT_MODEL);
  });

  it('isAnthropicConfigured is false without API key', () => {
    delete process.env.ANTHROPIC_API_KEY;
    expect(isAnthropicConfigured()).toBe(false);
  });
});
