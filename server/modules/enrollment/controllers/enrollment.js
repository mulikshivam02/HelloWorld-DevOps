const mongoose = require("mongoose")
const enrollmentService = require("../service")

// GET /api/v1/enrollment/me/:courseId -> { success, data: { enrolled, completedVideos } }
// Replaces the frontend's course.studentsEnroled.includes(user._id) check (plan §6, §8).
exports.getMyEnrollment = async (req, res) => {
  const { courseId } = req.params
  if (!mongoose.isValidObjectId(courseId)) {
    return res.status(400).json({ success: false, message: "Invalid course id" })
  }
  const { enrolled, completedVideos } = await enrollmentService.getProgress(req.user.id, courseId)
  return res.status(200).json({
    success: true,
    data: { enrolled, completedVideos: enrolled ? completedVideos : [] },
  })
}
