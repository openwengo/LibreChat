const mongoose = require('mongoose');
const { CacheKeys } = require('librechat-data-provider');
const { createToolApprovalGrantMethods } = require('@librechat/data-schemas');
const { configureTokenStore, createTokenStoreCredentialReader } = require('@librechat/api');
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

let configuredMethods = defaultMethods;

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

function getTokenStoreMethods() {
  return configuredMethods;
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
  initializeTokenStore,
  getTokenStoreMethods,
  getToolApprovalStorage,
};
