// Import the required modules
const express = require("express")
const router = express.Router()
const wrap = require("../utils/asyncHandler")

// Import the Controllers

// Course Controllers Import
const {
  createCourse,
  getAllCourses,
  getCourseDetails,
  getFullCourseDetails,
  editCourse,
  getInstructorCourses,
  deleteCourse,
} = require("../controllers/Course")

// Tags Controllers Import

// Categories Controllers Import
const {
  showAllCategories,
  createCategory,
  categoryPageDetails,
} = require("../controllers/Category")

// Sections Controllers Import
const {
  createSection,
  updateSection,
  deleteSection,
} = require("../controllers/Section")

// Sub-Sections Controllers Import
const {
  createSubSection,
  updateSubSection,
  deleteSubSection,
} = require("../controllers/Subsection")

// Rating Controllers Import
const {
  createRating,
  getAverageRating,
  getAllRatingReview,
} = require("../controllers/RatingandReview")
const {
  updateCourseProgress,
  getProgressPercentage,
} = require("../controllers/courseProgress")
// Importing Middlewares
const { auth, isInstructor, isStudent, isAdmin } = require("../middleware/auth")

// ********************************************************************************************************
//                                      Course routes
// ********************************************************************************************************

// Courses can Only be Created by Instructors
router.post("/createCourse", auth, isInstructor, wrap(createCourse))
// Edit Course routes
router.post("/editCourse", auth, isInstructor, wrap(editCourse))
//Add a Section to a Course
router.post("/addSection", auth, isInstructor, wrap(createSection))
// Update a Section
router.post("/updateSection", auth, isInstructor, wrap(updateSection))
// Delete a Section
router.post("/deleteSection", auth, isInstructor, wrap(deleteSection))
// Edit Sub Section
router.post("/updateSubSection", auth, isInstructor, wrap(updateSubSection))
// Delete Sub Section
router.post("/deleteSubSection", auth, isInstructor, wrap(deleteSubSection))
// Add a Sub Section to a Section
router.post("/addSubSection", auth, isInstructor, wrap(createSubSection))
// Get all Courses Under a Specific Instructor
router.get("/getInstructorCourses", auth, isInstructor, wrap(getInstructorCourses))
// Get all Registered Courses
router.get("/getAllCourses", wrap(getAllCourses))
// Get Details for a Specific Courses
router.post("/getCourseDetails", wrap(getCourseDetails))
// Get Details for a Specific Courses
router.post("/getFullCourseDetails", auth, wrap(getFullCourseDetails))
// To Update Course Progress
router.post("/updateCourseProgress", auth, isStudent, wrap(updateCourseProgress))
// To get Course Progress
// router.post("/getProgressPercentage", auth, isStudent, getProgressPercentage)
// Delete a Course (archives it instead when students are enrolled)
router.delete("/deleteCourse", auth, isInstructor, wrap(deleteCourse))

// ********************************************************************************************************
//                                      Category routes (Only by Admin)
// ********************************************************************************************************
// Category can Only be Created by Admin
// TODO: Put IsAdmin Middleware here
router.post("/createCategory", auth, isAdmin, wrap(createCategory))
router.get("/showAllCategories", wrap(showAllCategories))
router.post("/getCategoryPageDetails", wrap(categoryPageDetails))

// ********************************************************************************************************
//                                      Rating and Review
// ********************************************************************************************************
router.post("/createRating", auth, isStudent, wrap(createRating))
router.get("/getAverageRating", wrap(getAverageRating))
router.get("/getReviews", wrap(getAllRatingReview))

module.exports = router
