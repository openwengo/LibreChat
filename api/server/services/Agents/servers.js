/** What the web process does with MCP servers for a run that executes elsewhere. */
const { CacheKeys } = require('librechat-data-provider');
const { changeCredentials } = require('~/server/services/initializeOAuthReconnectManager');
const { getFlowStateManager, getMCPManager, getMCPServersRegistry } = require('~/config');
const { getGraphApiToken } = require('~/server/services/GraphTokenService');
const { tokenStoreMethods } = require('~/server/services/TokenStore');
const getLogStores = require('~/cache/getLogStores');
const db = require('~/models');

module.exports = {
  db: {
    ...tokenStoreMethods,
    findPluginAuthsByKeys: db.findPluginAuthsByKeys,
  },
  getManager: getMCPManager,
  getGraphToken: getGraphApiToken,
  onCredentialsChanging: changeCredentials,
  getFlows: () => getFlowStateManager(getLogStores(CacheKeys.FLOWS)),
  resolveAllowlists: (who) => getMCPServersRegistry().resolveAllowlists(who),
  recover: (...server) => getMCPServersRegistry().recoverServerConfig(...server),
};
