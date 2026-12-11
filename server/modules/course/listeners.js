// The course module's reactions to other modules' events.
const events = require("../../lib/events")
const Course = require("./models/Course")

const CONSUMER = "course"

// A deleted student is removed from the courses they were enrolled in.
events.subscribe("user.deleted", CONSUMER, async ({ data }) => {
  await Course.updateMany(
    { studentsEnroled: data.userId },
    { $pull: { studentsEnroled: data.userId } }
  )
})
