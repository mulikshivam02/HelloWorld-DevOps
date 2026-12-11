// The enrollment module's reactions to other modules' events.
const events = require("../../lib/events")
const enrollmentService = require("./service")

const CONSUMER = "enrollment"

// D9: a deleted student's enrollments and progress are deleted.
events.subscribe("user.deleted", CONSUMER, async ({ data }) => {
  await enrollmentService.removeAllForUser(data.userId)
})
