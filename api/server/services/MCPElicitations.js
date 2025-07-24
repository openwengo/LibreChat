const { ElicitationRegistry } = require('@librechat/api');

/** Pending MCP elicitations, shared by tool calls and the route that answers them. */
const elicitationRegistry = new ElicitationRegistry();

module.exports = { elicitationRegistry };
