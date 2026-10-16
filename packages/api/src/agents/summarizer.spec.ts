import type { AppConfig } from '@librechat/data-schemas';
import { loadSummaryServiceKeys } from './summarizer';

const env = {
  GOOGLE_SERVICE_KEY_FILE: JSON.stringify({ project_id: 'own', client_email: 'a@b.c' }),
};
const vertex = {
  region: 'europe-west1',
  serviceKeyFile: JSON.stringify({ project_id: 'vertex', client_email: 'a@b.c' }),
};
const configWith = (endpoints: Record<string, unknown> = {}): AppConfig =>
  ({ endpoints }) as unknown as AppConfig;

async function projects(
  input: Omit<Parameters<typeof loadSummaryServiceKeys>[0], 'env'>,
): Promise<Record<string, string | undefined>> {
  const keys = await loadSummaryServiceKeys({ env, ...input });
  return Object.fromEntries([...keys].map(([provider, key]) => [provider, key.project_id]));
}

describe('loadSummaryServiceKeys', () => {
  it("reads each agent's own block before the default one", async () => {
    const agents = [
      { endpoint: 'openAI', summarization: { provider: 'google' } },
      { endpoint: 'bedrock', summarization: { provider: 'Anthropic' } },
      { endpoint: 'custom', summarization: { provider: 'openAI' } },
    ];
    await expect(
      projects({
        agents,
        appConfig: configWith({ anthropic: { vertexConfig: vertex } }),
        summarization: undefined,
      }),
    ).resolves.toEqual({ google: 'own', anthropic: 'vertex' });
  });

  it('loads none for an agent that summarizes on its own endpoint or not at all', async () => {
    const summarization = { provider: 'google' };
    const agents = [
      { endpoint: 'google' },
      { endpoint: 'openAI', summarization: { ...summarization, enabled: false } },
      { endpoint: 'openAI', summarization: { model: 'm' } },
    ];
    await expect(projects({ agents, summarization, appConfig: configWith() })).resolves.toEqual({});
  });

  it('covers the blocks of all endpoints when subagents can be called', async () => {
    const appConfig = configWith({
      custom: [{ name: 'Gateway', summarization: { provider: 'google' } }],
    });
    const load = (enabled: boolean) =>
      projects({
        appConfig,
        summarization: undefined,
        agents: [{ endpoint: 'openAI', subagents: { enabled } }],
      });
    await expect(load(false)).resolves.toEqual({});
    await expect(load(true)).resolves.toEqual({ google: 'own' });
  });
});
