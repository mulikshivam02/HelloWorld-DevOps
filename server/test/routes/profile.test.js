// Characterization tests for /api/v1/profile/*.
const path = require("path")
const { v2: cloudinary } = require("cloudinary")

const User = require("../../modules/identity/models/User")
const Profile = require("../../modules/identity/models/Profile")
const Course = require("../../modules/course/models/Course")
const CourseProgress = require("../../modules/enrollment/models/CourseProgress")
const { api, bearer, flushEvents } = require("../helpers")
const { createStudent, createInstructor, createCourse, enroll } = require("../factories")

const PNG = path.join(__dirname, "..", "fixtures", "pixel.png")

describe("GET /api/v1/profile/getUserDetails", () => {
  it("200 returns the user with the profile populated", async () => {
    const user = await createStudent()
    const res = await api().get("/api/v1/profile/getUserDetails").set(bearer(user))
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      success: true,
      message: "User Data fetched successfully",
      data: {
        _id: String(user._id),
        email: user.email,
        accountType: "Student",
        additionalDetails: { _id: String(user.additionalDetails), about: expect.any(String) },
      },
    })
  })

  it("never includes the password hash or the reset token", async () => {
    const user = await createStudent({ token: "reset-token", resetPasswordExpires: new Date() })
    const res = await api().get("/api/v1/profile/getUserDetails").set(bearer(user))
    expect(res.body.data).not.toHaveProperty("password")
    expect(res.body.data).not.toHaveProperty("token")
    expect(res.body.data).not.toHaveProperty("resetPasswordExpires")
  })
})

describe("PUT /api/v1/profile/updateProfile", () => {
  it("200 updates names and profile fields and returns the updated user", async () => {
    const user = await createStudent()
    const res = await api()
      .put("/api/v1/profile/updateProfile")
      .set(bearer(user))
      .send({
        firstName: "Grace",
        lastName: "Hopper",
        dateOfBirth: "1906-12-09",
        about: "Admiral",
        contactNumber: "5551234",
        gender: "Female",
      })

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      success: true,
      message: "Profile updated successfully",
      updatedUserDetails: {
        firstName: "Grace",
        lastName: "Hopper",
        additionalDetails: {
          dateOfBirth: "1906-12-09",
          about: "Admiral",
          contactNumber: 5551234,
          gender: "Female",
        },
      },
    })
  })
})

describe("PUT /api/v1/profile/updateDisplayPicture", () => {
  it("200 uploads to Cloudinary and stores the image URL", async () => {
    const user = await createStudent()
    const res = await api()
      .put("/api/v1/profile/updateDisplayPicture")
      .set(bearer(user))
      .attach("displayPicture", PNG)

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      success: true,
      message: "Image Updated successfully",
      data: { _id: String(user._id), image: expect.stringMatching(/^https:\/\/res\.cloudinary\.test\//) },
    })
    expect(cloudinary.uploader.upload).toHaveBeenCalledWith(expect.any(String), {
      folder: "test-folder",
      height: 1000,
      quality: 1000,
      resource_type: "auto",
    })
  })

  it("500 when no file is sent", async () => {
    const user = await createStudent()
    const res = await api().put("/api/v1/profile/updateDisplayPicture").set(bearer(user))
    expect(res.status).toBe(500)
    expect(res.body.success).toBe(false)
  })
})

describe("GET /api/v1/profile/getEnrolledCourses", () => {
  it("200 lists enrolled courses with content, total duration and progress", async () => {
    const student = await createStudent()
    const { course, subSections } = await createCourse({ lectures: [[60, 90], [3600]] })
    await enroll(student, course, { completedVideos: [subSections[0]._id] })

    const res = await api().get("/api/v1/profile/getEnrolledCourses").set(bearer(student))

    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    expect(res.body.data).toHaveLength(1)
    const [enrolled] = res.body.data
    expect(enrolled).toMatchObject({
      _id: String(course._id),
      courseName: course.courseName,
      totalDuration: "1h 2m",
      progressPercentage: 33.33,
    })
    expect(enrolled.courseContent[0].subSection[0]).toMatchObject({
      title: expect.any(String),
      videoUrl: expect.any(String),
    })
  })

  it("reports 100% progress for a course without lectures", async () => {
    const student = await createStudent()
    const { course } = await createCourse()
    await enroll(student, course)
    const res = await api().get("/api/v1/profile/getEnrolledCourses").set(bearer(student))
    expect(res.body.data[0].progressPercentage).toBe(100)
    expect(res.body.data[0].totalDuration).toBeUndefined()
  })

  it("200 with an empty list when not enrolled anywhere", async () => {
    const student = await createStudent()
    const res = await api().get("/api/v1/profile/getEnrolledCourses").set(bearer(student))
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: true, data: [] })
  })
})

describe("GET /api/v1/profile/instructorDashboard", () => {
  it("200 returns per-course enrollment and revenue stats for the instructor", async () => {
    const instructor = await createInstructor()
    const { course } = await createCourse({ instructor, price: 300 })
    await enroll(await createStudent(), course)
    await enroll(await createStudent(), course)

    const res = await api().get("/api/v1/profile/instructorDashboard").set(bearer(instructor))

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      courses: [
        {
          _id: String(course._id),
          courseName: course.courseName,
          courseDescription: course.courseDescription,
          totalStudentsEnrolled: 2,
          totalAmountGenerated: 600,
        },
      ],
    })
  })

  it("401 for a student", async () => {
    const student = await createStudent()
    const res = await api().get("/api/v1/profile/instructorDashboard").set(bearer(student))
    expect(res.status).toBe(401)
  })
})

describe("DELETE /api/v1/profile/deleteProfile", () => {
  it("200 deletes the user, profile and progress, and removes them from enrolled courses", async () => {
    const student = await createStudent()
    const { course } = await createCourse()
    await enroll(student, course)

    const res = await api().delete("/api/v1/profile/deleteProfile").set(bearer(student))

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: true, message: "User deleted successfully" })
    expect(await User.findById(student._id)).toBeNull()
    expect(await Profile.findById(student.additionalDetails)).toBeNull()
    // Other modules clean up in their user.deleted listeners, after the response.
    await flushEvents()
    expect((await Course.findById(course._id)).studentsEnroled).toHaveLength(0)
    expect(await CourseProgress.countDocuments({ userId: student._id })).toBe(0)
  })

  it("404 when the user no longer exists", async () => {
    const student = await createStudent()
    const headers = bearer(student)
    await User.deleteOne({ _id: student._id })
    const res = await api().delete("/api/v1/profile/deleteProfile").set(headers)
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "User not found" })
  })
})
