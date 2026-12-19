import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OPENAI_DEFAULT_MODEL,
  isOpenAiConfigured,
  resolveOpenAiConfig,
} from '../../src/config.js';

describe('se-openai config', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('resolveOpenAiConfig uses OPENAI_MODEL with default fallback', () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    vi.stubEnv('OPENAI_MODEL', 'gpt-4o');
    expect(resolveOpenAiConfig()).toEqual({
      apiKey: 'sk-test',
      model: 'gpt-4o',
    });
  });

  it('defaults model to gpt-4o when OPENAI_MODEL unset', () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    delete process.env.OPENAI_MODEL;
    expect(resolveOpenAiConfig().model).toBe(OPENAI_DEFAULT_MODEL);
  });

  it('isOpenAiConfigured is false without API key', () => {
    delete process.env.OPENAI_API_KEY;
    expect(isOpenAiConfigured()).toBe(false);
  });
});
