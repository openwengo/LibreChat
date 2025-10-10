/** What the web process opens or signs for a run that executes elsewhere. */
const { CacheKeys } = require('librechat-data-provider');
const {
  createToolValueReader,
  createActionTokenReader,
  createWorkerStatusReader,
} = require('@librechat/api');
const { getEffectivePermissions, grantPermission } = require('~/server/services/PermissionService');
const { hasCapability } = require('~/server/middleware/roles/capabilities');
const { getToolApprovalStorage } = require('~/server/services/TokenStore');
const { getAppConfig } = require('~/server/services/Config');
const { getActionFlowStateManager } = require('~/config');
const { getLogStores, logViolation } = require('~/cache');
const { readGrant } = require('./host');
const db = require('~/models');

module.exports = {
  /** Approvals pin the sign-in kept in the MCP token store. */
  db: { ...db, ...getToolApprovalStorage() },
  readGrant,
  logViolation,
  hasCapability,
  grantPermission,
  getEffectivePermissions,
  adopt: (...connection) => require('~/server/services/Events/sharing').adopt(...connection),
  readValue: createToolValueReader(db),
  readWorker: createWorkerStatusReader(getAppConfig),
  readActionToken: createActionTokenReader({
    findToken: db.findToken,
    updateToken: db.updateToken,
    createToken: db.createToken,
    getFlows: () => getActionFlowStateManager(getLogStores(CacheKeys.FLOWS)),
  }),
  getConfig: ({ id, role, tenantId, idOnTheSource }) =>
    getAppConfig({ role, userId: id, tenantId, idOnTheSource }),
};
