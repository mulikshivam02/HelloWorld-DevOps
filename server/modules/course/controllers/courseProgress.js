// POST /api/v1/course/updateCourseProgress
// Checks the lecture against the course content, then records it with the enrollment
// module. It lives in the course module until enrollment has its own course projection
// (plan Phase 4b), so that the enrollment module never has to call the course module.
const Section = require("../models/Section")
const SubSection = require("../models/Subsection")
const Course = require("../models/Course")
const enrollmentService = require("../../enrollment/service")
const logger = require("../../../lib/logger")

exports.updateCourseProgress = async (req, res) => {
  const { courseId, subsectionId } = req.body
  const userId = req.user.id

  try {
    // Check if the subsection is valid
    const subsection = await SubSection.findById(subsectionId)
    if (!subsection) {
      return res.status(404).json({ error: "Invalid subsection" })
    }

    // The lecture must be part of this course; otherwise lectures from other courses
    // could be counted towards completion (and a certificate).
    const course = await Course.findById(courseId).select("courseContent")
    const belongsToCourse =
      course &&
      (await Section.exists({
        _id: { $in: course.courseContent },
        subSection: subsectionId,
      }))
    if (!belongsToCourse) {
      return res.status(404).json({ error: "Invalid subsection" })
    }

    const outcome = await enrollmentService.markLectureCompleted(userId, courseId, subsectionId)
    if (outcome === "no_progress") {
      return res.status(404).json({
        success: false,
        message: "Course progress Does Not Exist",
      })
    }
    if (outcome === "already_completed") {
      return res.status(400).json({ error: "Subsection already completed" })
    }

    return res.status(200).json({ message: "Course progress updated" })
  } catch (error) {
    logger.error({ err: error }, "Request failed")
    return res.status(500).json({ error: "Internal server error" })
  }
}

// (getProgressPercentage was never routed; kept commented out as before)
// exports.getProgressPercentage = async (req, res) => {
//   const { courseId } = req.body
//   const userId = req.user.id

//   if (!courseId) {
//     return res.status(400).json({ error: "Course ID not provided." })
//   }

//   try {
//     // Find the course progress document for the user and course
//     let courseProgress = await CourseProgress.findOne({
//       courseID: courseId,
//       userId: userId,
//     })
//       .populate({
//         path: "courseID",
//         populate: {
//           path: "courseContent",
//         },
//       })
//       .exec()

//     if (!courseProgress) {
//       return res
//         .status(400)
//         .json({ error: "Can not find Course Progress with these IDs." })
//     }
//     console.log(courseProgress, userId)
//     let lectures = 0
//     courseProgress.courseID.courseContent?.forEach((sec) => {
//       lectures += sec.subSection.length || 0
//     })

//     let progressPercentage =
//       (courseProgress.completedVideos.length / lectures) * 100

//     // To make it up to 2 decimal point
//     const multiplier = Math.pow(10, 2)
//     progressPercentage =
//       Math.round(progressPercentage * multiplier) / multiplier

//     return res.status(200).json({
//       data: progressPercentage,
//       message: "Succesfully fetched Course progress",
//     })
//   } catch (error) {
//     console.error(error)
//     return res.status(500).json({ error: "Internal server error" })
//   }
// }
