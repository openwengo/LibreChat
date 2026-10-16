import { EModelEndpoint } from 'librechat-data-provider';
import type { SummarizationConfig } from 'librechat-data-provider';
import type { AppConfig } from '@librechat/data-schemas';
import {
  isSummarizationAvailable,
  mergeSummarizationConfig,
  getEndpointSummarization,
  resolveSummarizationConfig,
} from './summarization';

const appConfigWith = (
  summarization: SummarizationConfig | undefined,
  endpoints: Record<string, unknown> = {},
): AppConfig => ({ summarization, endpoints }) as unknown as AppConfig;

describe('getEndpointSummarization', () => {
  const endpoints = {
    [EModelEndpoint.anthropic]: { summarization: { model: 'claude-haiku-4-5' } },
    all: { summarization: { enabled: false } },
    [EModelEndpoint.custom]: [{ name: 'Ollama', summarization: { enabled: false } }],
  } as unknown as AppConfig['endpoints'];

  it('reads a built-in endpoint block and matches custom endpoints by normalized name', () => {
    expect(getEndpointSummarization(endpoints, EModelEndpoint.anthropic)).toEqual({
      model: 'claude-haiku-4-5',
    });
    expect(getEndpointSummarization(endpoints, 'ollama')).toEqual({ enabled: false });
    expect(getEndpointSummarization(endpoints, 'OLLAMA')).toEqual({ enabled: false });
  });

  it('ignores `all` and endpoints without a block', () => {
    expect(getEndpointSummarization(endpoints, 'all')).toBeUndefined();
    expect(getEndpointSummarization(endpoints, EModelEndpoint.google)).toBeUndefined();
    expect(getEndpointSummarization(undefined, EModelEndpoint.anthropic)).toBeUndefined();
  });
});

describe('mergeSummarizationConfig', () => {
  const global: SummarizationConfig = {
    enabled: true,
    provider: EModelEndpoint.openAI,
    model: 'gpt-4o-mini',
    parameters: { apiKey: 'global-key', baseURL: 'https://gateway.example/v1', temperature: 0 },
    trigger: { type: 'token_ratio', value: 0.8 },
    prompt: 'global prompt',
    retainRecent: { turns: 2, tokens: 2000 },
    contextPruning: { enabled: true, keepLastAssistants: 3 },
    compaction: { threshold: 0.85, overflowRecovery: true },
  };

  it('returns whichever layer exists when the other is absent', () => {
    expect(mergeSummarizationConfig(undefined, undefined)).toBeUndefined();
    expect(mergeSummarizationConfig(global, undefined)).toBe(global);
    expect(mergeSummarizationConfig(undefined, { enabled: false })).toEqual({ enabled: false });
  });

  it('overrides fields one by one and merges the flat objects a level down', () => {
    expect(
      mergeSummarizationConfig(global, {
        enabled: false,
        retainRecent: { turns: 4 },
        contextPruning: { softTrimRatio: 0.5 },
        compaction: { threshold: false },
      }),
    ).toEqual({
      ...global,
      enabled: false,
      retainRecent: { turns: 4, tokens: 2000 },
      contextPruning: { enabled: true, keepLastAssistants: 3, softTrimRatio: 0.5 },
      compaction: { threshold: false, overflowRecovery: true },
    });
  });

  it('replaces the trigger whole instead of mixing its type and value', () => {
    const merged = mergeSummarizationConfig(global, {
      trigger: { type: 'remaining_tokens', value: 20000 },
    });
    expect(merged?.trigger).toEqual({ type: 'remaining_tokens', value: 20000 });
  });

  it('merges parameters onto the inherited target when the override keeps it', () => {
    const merged = mergeSummarizationConfig(global, { parameters: { temperature: 0.3 } });
    expect(merged).toMatchObject({ provider: EModelEndpoint.openAI, model: 'gpt-4o-mini' });
    expect(merged?.parameters).toEqual({
      apiKey: 'global-key',
      baseURL: 'https://gateway.example/v1',
      temperature: 0.3,
    });
  });

  it.each([
    ['a provider', { provider: EModelEndpoint.anthropic }],
    ['a model', { model: 'claude-haiku-4-5' }],
  ])('inherits no part of the target, credentials included, from %s', (_label, target) => {
    const merged = mergeSummarizationConfig(global, target);
    expect(merged).toEqual({
      enabled: true,
      ...target,
      trigger: global.trigger,
      prompt: global.prompt,
      retainRecent: global.retainRecent,
      contextPruning: global.contextPruning,
      compaction: global.compaction,
    });
    expect(merged).not.toHaveProperty('parameters');
  });
});

describe('resolveSummarizationConfig', () => {
  const appConfig = appConfigWith(
    { enabled: true, provider: EModelEndpoint.openAI, model: 'gpt-4o-mini', prompt: 'global' },
    {
      [EModelEndpoint.agents]: {
        summarization: { prompt: 'agents', trigger: { type: 'token_ratio', value: 0.7 } },
      },
      [EModelEndpoint.bedrock]: { summarization: { prompt: 'bedrock' } },
      [EModelEndpoint.custom]: [{ name: 'Ollama', summarization: { enabled: false } }],
    },
  );

  it('layers the endpoint block over the agents block for a saved agent', () => {
    expect(
      resolveSummarizationConfig({ appConfig, endpoint: EModelEndpoint.bedrock, savedAgent: true }),
    ).toEqual({
      enabled: true,
      provider: EModelEndpoint.openAI,
      model: 'gpt-4o-mini',
      prompt: 'bedrock',
      trigger: { type: 'token_ratio', value: 0.7 },
    });
  });

  it('skips the agents block for a model chosen directly', () => {
    expect(
      resolveSummarizationConfig({ appConfig, endpoint: EModelEndpoint.google, savedAgent: false }),
    ).toEqual(appConfig.summarization);
  });

  it("prefers the caller's matched endpoint config to a lookup by name", () => {
    expect(resolveSummarizationConfig({ appConfig, endpoint: 'Ollama' })?.enabled).toBe(false);
    expect(
      resolveSummarizationConfig({ appConfig, endpoint: 'Ollama', endpointConfig: {} })?.enabled,
    ).toBe(true);
  });

  it('stays undefined with nothing configured, keeping the self-summarizing defaults', () => {
    expect(
      resolveSummarizationConfig({ appConfig: appConfigWith(undefined), endpoint: 'anthropic' }),
    ).toBeUndefined();
    expect(resolveSummarizationConfig({ endpoint: EModelEndpoint.anthropic })).toBeUndefined();
  });
});

describe('isSummarizationAvailable', () => {
  it('is on by default, and off where nothing re-enables a disabled default', () => {
    expect(isSummarizationAvailable(undefined)).toBe(true);
    expect(isSummarizationAvailable(appConfigWith(undefined), EModelEndpoint.agents)).toBe(true);
    const off = appConfigWith({ enabled: false });
    expect(isSummarizationAvailable(off)).toBe(false);
    expect(isSummarizationAvailable(off, EModelEndpoint.agents)).toBe(false);
    expect(isSummarizationAvailable(off, EModelEndpoint.openAI)).toBe(false);
  });

  it('answers exactly for an endpoint a model is chosen on directly', () => {
    const appConfig = appConfigWith(
      { enabled: true },
      { [EModelEndpoint.anthropic]: { summarization: { enabled: false } } },
    );
    expect(isSummarizationAvailable(appConfig, EModelEndpoint.anthropic)).toBe(false);
    expect(isSummarizationAvailable(appConfig, EModelEndpoint.openAI)).toBe(true);
    expect(isSummarizationAvailable(appConfig)).toBe(true);
  });

  it('lets one endpoint opt in under a disabled default', () => {
    const appConfig = appConfigWith(
      { enabled: false },
      { [EModelEndpoint.custom]: [{ name: 'vLLM', summarization: { enabled: true } }] },
    );
    expect(isSummarizationAvailable(appConfig, 'vLLM')).toBe(true);
    expect(isSummarizationAvailable(appConfig, EModelEndpoint.openAI)).toBe(false);
    expect(isSummarizationAvailable(appConfig, EModelEndpoint.agents)).toBe(true);
    expect(isSummarizationAvailable(appConfig)).toBe(true);
  });

  it('keeps a saved agent available while any provider it could run on opts in', () => {
    const disabledAgents = {
      [EModelEndpoint.agents]: { summarization: { enabled: false } },
    };
    expect(
      isSummarizationAvailable(
        appConfigWith({ enabled: true }, disabledAgents),
        EModelEndpoint.agents,
      ),
    ).toBe(false);
    expect(
      isSummarizationAvailable(
        appConfigWith(
          { enabled: true },
          {
            ...disabledAgents,
            [EModelEndpoint.bedrock]: { summarization: { enabled: true } },
          },
        ),
        EModelEndpoint.agents,
      ),
    ).toBe(true);
    /** Models chosen directly do not read the agents block. */
    expect(isSummarizationAvailable(appConfigWith({ enabled: true }, disabledAgents))).toBe(true);
  });
});
