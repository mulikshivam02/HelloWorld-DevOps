// The enrollment module's public interface. Every "is this student enrolled?" read in
// the app goes through here (later: GET /internal/enrollments/:userId/:courseId, §5).
// The enrollment module calls no other module.
const mongoose = require("mongoose")
const Enrollment = require("./models/Enrollment")
const CourseProgress = require("./models/CourseProgress")
const events = require("../../lib/events")

const ACTIVE = "active"
const isDuplicateKey = (error) => error?.code === 11000

exports.isEnrolled = async (userId, courseId) =>
  Boolean(await Enrollment.exists({ userId, courseId, status: ACTIVE }))

// { enrolled, completedVideos: [subSectionId] }
exports.getProgress = async (userId, courseId) => {
  const [enrolled, progress] = await Promise.all([
    exports.isEnrolled(userId, courseId),
    CourseProgress.findOne({ userId, courseID: courseId }).select("completedVideos"),
  ])
  return {
    enrolled,
    completedVideos: (progress?.completedVideos || []).map(String),
  }
}

// Map courseId -> completedVideos for one student.
exports.getCompletedVideosByCourse = async (userId, courseIds) => {
  const records = await CourseProgress.find({ userId, courseID: { $in: courseIds } }).select(
    "courseID completedVideos"
  )
  return new Map(records.map((p) => [String(p.courseID), p.completedVideos.map(String)]))
}

// The student's active enrollments' course ids, oldest enrollment first.
exports.listEnrolledCourseIds = async (userId) => {
  const enrollments = await Enrollment.find({ userId, status: ACTIVE })
    .sort({ enrolledAt: 1, _id: 1 })
    .select("courseId")
  return enrollments.map((e) => String(e.courseId))
}

exports.countActive = (courseId) => Enrollment.countDocuments({ courseId, status: ACTIVE })

// Map courseId -> number of active enrollments (courses without any are omitted).
// Accepts ids as strings or ObjectIds (aggregation pipelines are not cast by Mongoose).
exports.countActiveByCourse = async (courseIds) => {
  const ids = courseIds.map((id) => new mongoose.Types.ObjectId(String(id)))
  const rows = await Enrollment.aggregate([
    { $match: { courseId: { $in: ids }, status: ACTIVE } },
    { $group: { _id: "$courseId", count: { $sum: 1 } } },
  ])
  return new Map(rows.map((r) => [String(r._id), r.count]))
}

// Enrolls the student in each course; idempotent (a repeat changes nothing).
// Creates the progress record and publishes enrollment.created for each new
// enrollment. Returns the ids of the courses the student was newly enrolled in.
exports.enroll = async ({ userId, courseIds, orderId = null }) => {
  const created = []
  for (const courseId of courseIds) {
    let isNew = false
    try {
      const result = await Enrollment.updateOne(
        { userId, courseId },
        { $setOnInsert: { userId, courseId, orderId, status: ACTIVE, enrolledAt: new Date() } },
        { upsert: true }
      )
      isNew = result.upsertedCount === 1
    } catch (error) {
      // A concurrent enroll of the same pair won the race: already enrolled.
      if (!isDuplicateKey(error)) throw error
    }

    try {
      await CourseProgress.updateOne(
        { userId, courseID: courseId },
        { $setOnInsert: { completedVideos: [] } },
        { upsert: true }
      )
    } catch (error) {
      if (!isDuplicateKey(error)) throw error
    }

    if (isNew) {
      created.push(String(courseId))
      events.publish(
        "enrollment.created",
        { userId: String(userId), courseId: String(courseId), orderId },
        { producer: "enrollment" }
      )
    }
  }
  return created
}

// Marks a lecture completed. Returns "no_progress" when the student has no progress
// record for the course, "already_completed", or "completed".
exports.markLectureCompleted = async (userId, courseId, subSectionId) => {
  const progress = await CourseProgress.findOne({ userId, courseID: courseId })
  if (!progress) return "no_progress"
  if (progress.completedVideos.some((id) => String(id) === String(subSectionId))) {
    return "already_completed"
  }
  await CourseProgress.updateOne(
    { _id: progress._id },
    { $addToSet: { completedVideos: subSectionId } }
  )
  return "completed"
}

// D9: a deleted user's enrollments and progress go away; the course module is told
// through enrollment.revoked.
exports.removeAllForUser = async (userId) => {
  const enrollments = await Enrollment.find({ userId }).select("courseId")
  await Enrollment.deleteMany({ userId })
  await CourseProgress.deleteMany({ userId })
  for (const { courseId } of enrollments) {
    events.publish(
      "enrollment.revoked",
      { userId: String(userId), courseId: String(courseId), reason: "user_deleted" },
      { producer: "enrollment" }
    )
  }
}
