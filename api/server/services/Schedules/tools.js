const { createScheduleTools } = require('@librechat/api');
const { getRoleByName } = require('~/models');

/**
 * The schedule REST handlers, registered by the schedules route when it loads.
 * The tools reuse them instead of requiring the route, which would form a
 * require cycle through the tool loader.
 */
let handlers;

function setScheduleHandlers(value) {
  handlers = value;
}

/** Builds the scheduled chat tools for one agent run. */
function loadScheduleTools({ req, agent }) {
  if (handlers == null) {
    throw new Error('Scheduled chat handlers are not registered');
  }
  return createScheduleTools(
    { handlers, getRoleByName, domain: process.env.DOMAIN_CLIENT },
    { req, agentId: agent?.id },
  );
}

module.exports = { setScheduleHandlers, loadScheduleTools };
