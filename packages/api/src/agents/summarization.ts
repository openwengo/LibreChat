import {
  EModelEndpoint,
  isAgentsEndpoint,
  removeNullishValues,
  normalizeEndpointName,
} from 'librechat-data-provider';
import type { SummarizationConfig } from 'librechat-data-provider';
import type { AppConfig } from '@librechat/data-schemas';

type EndpointSummarization = { summarization?: SummarizationConfig };

/**
 * Endpoint keys that hold one endpoint's own block. `all` is left out: the top-level
 * `summarization` block is the deployment default, so `endpoints.all` carries none.
 */
const builtInEndpoints = new Set<string>([
  EModelEndpoint.openAI,
  EModelEndpoint.google,
  EModelEndpoint.anthropic,
  EModelEndpoint.azureOpenAI,
  EModelEndpoint.bedrock,
  EModelEndpoint.agents,
]);

/** The `summarization` block an endpoint declares itself; custom endpoints match by name. */
export function getEndpointSummarization(
  endpoints: AppConfig['endpoints'],
  endpoint: string | undefined,
): SummarizationConfig | undefined {
  if (endpoints == null || endpoint == null || endpoint === '') {
    return undefined;
  }
  if (builtInEndpoints.has(endpoint)) {
    const block = endpoints[endpoint as keyof typeof endpoints] as
      | EndpointSummarization
      | undefined;
    return block?.summarization;
  }
  const name = normalizeEndpointName(endpoint);
  return endpoints[EModelEndpoint.custom]?.find(
    (config) => normalizeEndpointName(config.name) === name,
  )?.summarization;
}

/** Every `summarization` block an endpoint declares. */
export function listEndpointSummarizations(
  endpoints: AppConfig['endpoints'],
): SummarizationConfig[] {
  return [
    ...[...builtInEndpoints].map((name) => getEndpointSummarization(endpoints, name)),
    ...(endpoints?.[EModelEndpoint.custom] ?? []).map((config) => config.summarization),
  ].filter((config) => config != null);
}

function mergeFlat<T extends object>(base: T | undefined, override: T | undefined): T | undefined {
  if (base == null || override == null) {
    return override ?? base;
  }
  return { ...base, ...override };
}

/**
 * Layers one `summarization` block over another, field by field. The flat `retainRecent`,
 * `contextPruning` and `compaction` objects merge a level down; `trigger` replaces whole, since its
 * type and value only make sense together. The summarizer target (`provider`, `model`, `parameters`) is atomic:
 * an override naming a provider or model inherits none of the three, because inherited
 * parameters may carry the lower layer's base URL and API key to a different provider.
 */
export function mergeSummarizationConfig(
  base: SummarizationConfig | undefined,
  override: SummarizationConfig | undefined,
): SummarizationConfig | undefined {
  if (base == null || override == null) {
    return override ?? base;
  }
  const { provider, model, parameters, retainRecent, contextPruning, compaction, ...fields } =
    override;
  const retargets = provider != null || model != null;
  return removeNullishValues({
    ...base,
    ...fields,
    provider: retargets ? provider : base.provider,
    model: retargets ? model : base.model,
    parameters: retargets ? parameters : mergeFlat(base.parameters, parameters),
    retainRecent: mergeFlat(base.retainRecent, retainRecent),
    contextPruning: mergeFlat(base.contextPruning, contextPruning),
    compaction: mergeFlat(base.compaction, compaction),
  });
}

/**
 * The summarization config an agent runs with: the top-level block, then
 * `endpoints.agents.summarization` for a saved agent, then its endpoint's own block. With none
 * configured the result is `undefined`, which keeps the self-summarizing defaults.
 */
export function resolveSummarizationConfig({
  appConfig,
  endpoint,
  endpointConfig,
  savedAgent = false,
}: {
  appConfig?: Pick<AppConfig, 'summarization' | 'endpoints'>;
  /** The endpoint the agent runs on: a built-in endpoint or a custom endpoint's name. */
  endpoint?: string;
  /** The endpoint's config when the caller already matched it, as for a custom endpoint. */
  endpointConfig?: EndpointSummarization;
  /** A saved agent, as opposed to a model chosen directly, also takes `endpoints.agents`. */
  savedAgent?: boolean;
}): SummarizationConfig | undefined {
  const endpoints = appConfig?.endpoints;
  const agentsLayer =
    savedAgent && !isAgentsEndpoint(endpoint)
      ? getEndpointSummarization(endpoints, EModelEndpoint.agents)
      : undefined;
  const endpointLayer =
    endpointConfig != null
      ? endpointConfig.summarization
      : getEndpointSummarization(endpoints, endpoint);
  return mergeSummarizationConfig(
    mergeSummarizationConfig(appConfig?.summarization, agentsLayer),
    endpointLayer,
  );
}

/**
 * `appConfig` as the checks of one agent's summarizer read it. They take an address or a credential
 * that differs from `config.summarization`, librechat.yaml's own block, for one a stored document
 * holds. The endpoint blocks are librechat.yaml's too, so they are layered over it here the way
 * {@link resolveSummarizationConfig} layers them over the served one.
 */
export function withEndpointSummarization(
  appConfig: AppConfig | undefined,
  target: { endpoint?: string; savedAgent?: boolean },
): AppConfig | undefined {
  if (!appConfig || listEndpointSummarizations(appConfig.endpoints).length === 0) {
    return appConfig;
  }
  const { config, endpoints } = appConfig;
  const summarization = resolveSummarizationConfig({
    ...target,
    appConfig: { endpoints, summarization: config?.summarization as SummarizationConfig },
  });
  return { ...appConfig, config: { ...config, summarization } };
}

/**
 * Whether a request on `endpoint` may summarize, decided before its agent is loaded. A saved
 * agent's provider is not known yet, so the agents endpoint answers whether any provider it
 * could run on keeps summarization on; without an endpoint the question covers the deployment.
 * Each initialized agent's resolved config still decides its own run.
 */
export function isSummarizationAvailable(
  appConfig: Pick<AppConfig, 'summarization' | 'endpoints'> | undefined,
  endpoint?: string,
): boolean {
  if (endpoint != null && endpoint !== '' && !isAgentsEndpoint(endpoint)) {
    return resolveSummarizationConfig({ appConfig, endpoint })?.enabled !== false;
  }
  const global = appConfig?.summarization;
  /** Models chosen directly inherit the default without the agents layer. */
  if (endpoint == null && global?.enabled !== false) {
    return true;
  }
  const endpoints = appConfig?.endpoints;
  const agentsLayer = getEndpointSummarization(endpoints, EModelEndpoint.agents);
  if (mergeSummarizationConfig(global, agentsLayer)?.enabled !== false) {
    return true;
  }
  return listEndpointSummarizations(endpoints).some((config) => config.enabled === true);
}
