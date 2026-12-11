// The enrollment module's reactions to other modules' events.
const events = require("../../lib/events")
const CourseProgress = require("./models/CourseProgress")

const CONSUMER = "enrollment"

// A deleted student loses their progress records (D9).
events.subscribe("user.deleted", CONSUMER, async ({ data }) => {
  await CourseProgress.deleteMany({ userId: data.userId })
})
