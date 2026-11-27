// Characterization tests for /api/v1/ai/*. Gemini is the @google/genai test double;
// the video download goes through a stubbed fetch.
const genai = require("@google/genai")

const { api, bearer } = require("../helpers")
const { createStudent, createInstructor, createCourse, enroll } = require("../factories")

const stubVideoDownload = () =>
  jest
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("fake video bytes", { headers: { "content-type": "video/mp4" } }))

const summarize = (user, body) => api().post("/api/v1/ai/summarize-video").set(bearer(user)).send(body)

describe("POST /api/v1/ai/summarize-video", () => {
  it("200 returns the Gemini summary and cleans up the uploaded file", async () => {
    const fetchSpy = stubVideoDownload()
    const { course, subSections } = await createCourse({ lectures: [[60]] })
    const student = await createStudent()
    await enroll(student, course)

    const res = await summarize(student, {
      courseId: String(course._id),
      subSectionId: String(subSections[0]._id),
    })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      success: true,
      data: { summary: "## 1. Overview\nTest summary of the lecture.", model: "gemini-test-model" },
    })
    expect(fetchSpy).toHaveBeenCalledWith(subSections[0].videoUrl)
    expect(genai.__files.upload).toHaveBeenCalledWith({
      file: expect.any(String),
      config: { mimeType: "video/mp4" },
    })
    expect(genai.__files.delete).toHaveBeenCalledWith({ name: "files/test-video" })
  })

  it("400 without courseId or subSectionId", async () => {
    const student = await createStudent()
    const res = await summarize(student, { courseId: "x" })
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ success: false, message: "courseId and subSectionId are required" })
  })

  it("404 for an unknown lecture", async () => {
    const { course } = await createCourse()
    const student = await createStudent()
    await enroll(student, course)
    const res = await summarize(student, {
      courseId: String(course._id),
      subSectionId: "6600000000000000000000aa",
    })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "Course or lecture not found" })
  })

  it("403 when not enrolled", async () => {
    const { course, subSections } = await createCourse({ lectures: [[60]] })
    const student = await createStudent()
    const res = await summarize(student, {
      courseId: String(course._id),
      subSectionId: String(subSections[0]._id),
    })
    expect(res.status).toBe(403)
    expect(res.body).toEqual({ success: false, message: "You are not enrolled in this course" })
  })

  it("404 when the lecture belongs to another course", async () => {
    const { course } = await createCourse({ lectures: [[60]] })
    const { subSections: foreign } = await createCourse({ lectures: [[60]] })
    const student = await createStudent()
    await enroll(student, course)
    const res = await summarize(student, {
      courseId: String(course._id),
      subSectionId: String(foreign[0]._id),
    })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "Lecture video not found for this course" })
  })

  it("500 with Gemini's error message when generation fails", async () => {
    stubVideoDownload()
    genai.__models.generateContent.mockRejectedValueOnce(new Error("quota exceeded"))
    const { course, subSections } = await createCourse({ lectures: [[60]] })
    const student = await createStudent()
    await enroll(student, course)
    const res = await summarize(student, {
      courseId: String(course._id),
      subSectionId: String(subSections[0]._id),
    })
    expect(res.status).toBe(500)
    expect(res.body).toEqual({ success: false, message: "quota exceeded" })
    expect(genai.__files.delete).toHaveBeenCalled()
  })

  it("401 for an instructor", async () => {
    const instructor = await createInstructor()
    const res = await summarize(instructor, {})
    expect(res.status).toBe(401)
  })
})
