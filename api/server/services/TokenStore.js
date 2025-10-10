const mongoose = require('mongoose');
const { CacheKeys } = require('librechat-data-provider');
const { createToolApprovalGrantMethods } = require('@librechat/data-schemas');
const {
  deferTokenStore,
  configureTokenStore,
  createTokenStoreErasureMethods,
  createTokenStoreCredentialReader,
} = require('@librechat/api');
const { findToken, updateToken, createToken, deleteTokens, findTokenUserIds } = require('~/models');
const { getFlowStateManager } = require('~/config');
const { getLogStores } = require('~/cache');

const defaultMethods = {
  findToken,
  updateToken,
  createToken,
  deleteTokens,
  listTokenUserIds: findTokenUserIds,
};

/** Unset until first use, so the deployment namespace is read after the environment is loaded. */
let configuredMethods = null;

function initializeTokenStore(appConfig) {
  const tokenStoreConfig = appConfig?.config?.auth?.tokenStore;
  configuredMethods = configureTokenStore({
    config: tokenStoreConfig ?? null,
    acquireLease: (id, options) =>
      getFlowStateManager(getLogStores(CacheKeys.FLOWS)).acquireLease(id, options),
    defaultMethods,
  });
  return configuredMethods;
}

/** The configured store; before `initializeTokenStore` (CLIs, early callers), deployment-scoped MongoDB. */
function getTokenStoreMethods() {
  configuredMethods ??= configureTokenStore({ config: null, defaultMethods });
  return configuredMethods;
}

/** For wiring built as its module loads, which is before the store is configured. */
const tokenStoreMethods = deferTokenStore(getTokenStoreMethods);

/** Account erasure's token methods, so MCP credentials are erased from the store that holds them. */
function getErasureTokenMethods() {
  return createTokenStoreErasureMethods({ getStore: getTokenStoreMethods, deleteTokens });
}

let toolApprovalStorage = null;

/** Tool approvals pin the OAuth generation held by the same store MCP connections authenticate from. */
function getToolApprovalStorage() {
  toolApprovalStorage ??= createToolApprovalGrantMethods(mongoose, {
    readOAuthCredentials: createTokenStoreCredentialReader(getTokenStoreMethods),
  });
  return toolApprovalStorage;
}

module.exports = {
  tokenStoreMethods,
  initializeTokenStore,
  getTokenStoreMethods,
  getErasureTokenMethods,
  getToolApprovalStorage,
};
