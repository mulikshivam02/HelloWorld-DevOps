// In-process event bus (plan Phase 0). Producers publish domain events; other modules
// react in listeners instead of being called directly. The envelope matches plan §4,
// so Phase 2 can swap this module for the outbox + RabbitMQ without touching callers.
//
// Listeners run asynchronously after publish() returns (the request does not wait for
// them). A failing listener is logged and does not affect the producer or other
// listeners. flush() waits for all running listeners (tests, graceful shutdown).
const { randomUUID } = require("crypto")
const logger = require("./logger")
const { getRequestId } = require("./requestContext")

// type -> Map(consumer -> handler)
const subscriptions = new Map()
const running = new Set()

// Registers `handler` for events of `type` on behalf of `consumer` (a module name).
// Subscribing again with the same consumer replaces the handler, so loading a
// listeners file twice never doubles the side effects.
function subscribe(type, consumer, handler) {
  if (!subscriptions.has(type)) subscriptions.set(type, new Map())
  subscriptions.get(type).set(consumer, handler)
}

// correlationId defaults to the id of the request being handled (x-request-id).
function publish(type, data, { producer, correlationId = getRequestId() } = {}) {
  const event = {
    id: randomUUID(),
    type,
    version: 1,
    occurredAt: new Date().toISOString(),
    producer,
    correlationId,
    data,
  }
  for (const [consumer, handler] of subscriptions.get(type) || []) {
    const run = Promise.resolve()
      .then(() => handler(event))
      .catch((error) => {
        logger.error(
          { err: error, consumer, eventType: type, eventId: event.id },
          "Event listener failed"
        )
      })
      .finally(() => running.delete(run))
    running.add(run)
  }
  return event
}

// Resolves once no listener is running, including listeners started by listeners.
async function flush() {
  while (running.size > 0) {
    await Promise.allSettled([...running])
  }
}

module.exports = { subscribe, publish, flush }
