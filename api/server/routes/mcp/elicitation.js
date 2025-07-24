const express = require('express');
const { createElicitationResponseHandler } = require('@librechat/api');
const { elicitationRegistry } = require('~/server/services/MCPElicitations');
const { requireJwtAuth } = require('~/server/middleware');

const router = express.Router();

/**
 * Answer an MCP server's elicitation request
 * @route POST /api/mcp/elicitations/:id/respond
 */
router.post('/:id/respond', requireJwtAuth, createElicitationResponseHandler(elicitationRegistry));

module.exports = router;
