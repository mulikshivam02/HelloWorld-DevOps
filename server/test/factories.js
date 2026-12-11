// Fixture factories. All data is synthetic; never load anything from mongo-backup*.
const bcrypt = require("bcrypt")

const User = require("../modules/identity/models/User")
const Profile = require("../modules/identity/models/Profile")
const Category = require("../modules/course/models/Category")
const Course = require("../modules/course/models/Course")
const Section = require("../modules/course/models/Section")
const SubSection = require("../modules/course/models/Subsection")
const CourseProgress = require("../modules/enrollment/models/CourseProgress")
const Enrollment = require("../modules/enrollment/models/Enrollment")
const RatingAndReview = require("../modules/review/models/RatingandReview")
const Certificate = require("../modules/certificate/models/Certificate")
const OTP = require("../modules/identity/models/OTP")

const PASSWORD = "Passw0rd!"
let passwordHashPromise
const passwordHash = () => {
  // Low cost factor keeps tests fast; bcrypt.compare works with any cost.
  passwordHashPromise = passwordHashPromise || bcrypt.hash(PASSWORD, 4)
  return passwordHashPromise
}

let seq = 0
const next = () => {
  seq += 1
  return seq
}

async function createUser({ accountType = "Student", profile = {}, ...overrides } = {}) {
  const n = next()
  const additionalDetails = await Profile.create({
    gender: null,
    dateOfBirth: null,
    about: `About user ${n}`,
    contactNumber: null,
    ...profile,
  })
  return User.create({
    firstName: `First${n}`,
    lastName: `Last${n}`,
    email: `user${n}@example.test`,
    password: await passwordHash(),
    accountType,
    additionalDetails: additionalDetails._id,
    image: "",
    ...overrides,
  })
}

const createStudent = (overrides) => createUser({ ...overrides, accountType: "Student" })
const createInstructor = (overrides) => createUser({ ...overrides, accountType: "Instructor" })
const createAdmin = (overrides) => createUser({ ...overrides, accountType: "Admin" })

async function createCategory(overrides = {}) {
  const n = next()
  return Category.create({ name: `Category ${n}`, description: `Category ${n} description`, ...overrides })
}

async function createSubSection(overrides = {}) {
  const n = next()
  return SubSection.create({
    title: `Lecture ${n}`,
    timeDuration: "120",
    description: `Lecture ${n} description`,
    videoUrl: `https://res.cloudinary.test/videos/lecture-${n}.mp4`,
    ...overrides,
  })
}

// Creates a course the way the createCourse controller does (also pushes the course into
// the category's courses), plus optional content.
// `lectures` is an array of sections, each an array of lecture durations in seconds.
async function createCourse({
  instructor,
  category,
  status = "Published",
  lectures = [],
  ...overrides
} = {}) {
  const n = next()
  instructor = instructor || (await createInstructor())
  category = category || (await createCategory())

  const sections = []
  const subSections = []
  for (const [i, durations] of lectures.entries()) {
    const subs = []
    for (const duration of durations) {
      subs.push(await createSubSection({ timeDuration: `${duration}` }))
    }
    subSections.push(...subs)
    sections.push(
      await Section.create({ sectionName: `Section ${i + 1}`, subSection: subs.map((s) => s._id) })
    )
  }

  const course = await Course.create({
    courseName: `Course ${n}`,
    courseDescription: `Course ${n} description`,
    instructor: instructor._id,
    whatYouWillLearn: "Things",
    price: 499,
    tag: ["tag1", "tag2"],
    category: category._id,
    thumbnail: `https://res.cloudinary.test/thumbs/course-${n}.png`,
    status,
    instructions: ["Bring a laptop"],
    courseContent: sections.map((s) => s._id),
    ...overrides,
  })
  await Category.updateOne({ _id: category._id }, { $push: { courses: course._id } })

  return { course, instructor, category, sections, subSections }
}

// Enrolls a student the way the app does since Phase 0: an Enrollment (the source of
// truth), a CourseProgress record, and the legacy Course.studentsEnroled copy.
async function enroll(student, course, { completedVideos = [], orderId = null } = {}) {
  await Enrollment.create({ userId: student._id, courseId: course._id, orderId })
  await Course.updateOne({ _id: course._id }, { $addToSet: { studentsEnroled: student._id } })
  return CourseProgress.create({
    courseID: course._id,
    userId: student._id,
    completedVideos,
  })
}

async function createReview({ user, course, rating = 4, review = "Great course" }) {
  const doc = await RatingAndReview.create({ user: user._id, course: course._id, rating, review })
  await Course.updateOne({ _id: course._id }, { $push: { ratingAndReviews: doc._id } })
  return doc
}

async function createCertificate({ user, course, ...overrides }) {
  return Certificate.create({
    course: course._id,
    user: user._id,
    studentName: `${user.firstName} ${user.lastName}`,
    courseName: course.courseName,
    instructorName: "Instructor Name",
    verificationCode: `CODE${next()}`,
    ...overrides,
  })
}

// Inserts an OTP directly, bypassing model hooks (so no email is sent while seeding).
async function createOtp({ email, otp = "123456", createdAt = new Date() }) {
  await OTP.collection.insertOne({ email, otp, createdAt })
  return { email, otp }
}

module.exports = {
  PASSWORD,
  createUser,
  createStudent,
  createInstructor,
  createAdmin,
  createCategory,
  createSubSection,
  createCourse,
  enroll,
  createReview,
  createCertificate,
  createOtp,
}
