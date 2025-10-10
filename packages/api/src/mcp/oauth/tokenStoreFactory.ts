import type { TTokenStoreConfig } from 'librechat-data-provider';
import type { AcquireTokenStoreLease } from './storage/guards';
import {
  createParameterStoreTokenMethods,
  createSecretsManagerTokenMethods,
  type MCPTokenStore,
} from './storage';
import { resolvePrefixTemplate } from './storage/awsUtils';
import { withTokenStoreLease } from './storage/guards';
import { scopeMCPOAuthTokenMethods } from './scope';
import { MCPTokenStorage } from './tokens';

export interface TokenStoreFactoryParams {
  config?: TTokenStoreConfig | null;
  defaultMethods: MCPTokenStore;
  acquireLease?: AcquireTokenStoreLease;
}

/** A store for wiring built before the configured one exists: each call resolves the current store. */
export function deferTokenStore(getStore: () => MCPTokenStore): MCPTokenStore {
  return {
    findToken: (...args) => getStore().findToken(...args),
    createToken: (...args) => getStore().createToken(...args),
    updateToken: (...args) => getStore().updateToken(...args),
    deleteTokens: (...args) => getStore().deleteTokens(...args),
    listTokenUserIds: (...args) => getStore().listTokenUserIds(...args),
  };
}

export function configureTokenStore({
  config,
  defaultMethods,
  acquireLease,
}: TokenStoreFactoryParams): MCPTokenStore {
  const backend = config?.backend ?? 'mongo';
  const encryptBeforeStore = config?.encryptBeforeStore ?? true;
  MCPTokenStorage.setEncryptionPreference(encryptBeforeStore);

  if (backend !== 'mongo' && !acquireLease) {
    throw new Error('AWS token storage requires a shared mutation lease');
  }
  const wrap = (methods: MCPTokenStore, prefix?: string): MCPTokenStore =>
    scopeMCPOAuthTokenMethods(
      acquireLease && backend !== 'mongo'
        ? withTokenStoreLease(methods, acquireLease, resolvePrefixTemplate(prefix))
        : methods,
    );

  switch (backend) {
    case 'aws-parameter':
      return wrap(
        createParameterStoreTokenMethods({
          awsConfig: config?.aws,
          retry: config?.aws?.retry,
        }),
        config?.aws?.parameterPrefix,
      );
    case 'aws-secrets':
      return wrap(
        createSecretsManagerTokenMethods({
          awsConfig: config?.aws,
          retry: config?.aws?.retry,
        }),
        config?.aws?.secretPrefix,
      );
    case 'mongo':
    default:
      return scopeMCPOAuthTokenMethods(defaultMethods);
  }
}
