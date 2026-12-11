// Characterization tests for section and subsection routes under /api/v1/course.
const path = require("path")

const Course = require("../../modules/course/models/Course")
const Section = require("../../modules/course/models/Section")
const SubSection = require("../../modules/course/models/Subsection")
const { api, bearer } = require("../helpers")
const { createInstructor, createCourse } = require("../factories")

const VIDEO = path.join(__dirname, "..", "fixtures", "lecture.mp4")
const NOT_OWNER = { success: false, message: "You are not the instructor of this course" }

describe("POST /api/v1/course/addSection", () => {
  it("200 creates the section and returns the course with content populated", async () => {
    const { course, instructor } = await createCourse()
    const res = await api()
      .post("/api/v1/course/addSection")
      .set(bearer(instructor))
      .send({ sectionName: "Intro", courseId: String(course._id) })

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      success: true,
      message: "Section created successfully",
      updatedCourse: { _id: String(course._id), courseContent: [{ sectionName: "Intro", subSection: [] }] },
    })
  })

  it("400 when sectionName or courseId is missing", async () => {
    const { course, instructor } = await createCourse()
    const res = await api()
      .post("/api/v1/course/addSection")
      .set(bearer(instructor))
      .send({ courseId: String(course._id) })
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ success: false, message: "Missing required properties" })
  })

  it("403 for an instructor who does not own the course (§1.3)", async () => {
    const { course } = await createCourse()
    const intruder = await createInstructor()
    const res = await api()
      .post("/api/v1/course/addSection")
      .set(bearer(intruder))
      .send({ sectionName: "Injected", courseId: String(course._id) })
    expect(res.status).toBe(403)
    expect(res.body).toEqual(NOT_OWNER)
    expect((await Course.findById(course._id)).courseContent).toHaveLength(0)
    expect(await Section.countDocuments()).toBe(0)
  })

  it("404 for an unknown course", async () => {
    const { course, instructor } = await createCourse()
    await Course.deleteOne({ _id: course._id })
    const res = await api()
      .post("/api/v1/course/addSection")
      .set(bearer(instructor))
      .send({ sectionName: "Intro", courseId: String(course._id) })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "Course not found" })
  })
})

describe("POST /api/v1/course/updateSection", () => {
  it("200 renames the section; message holds the section and data the course", async () => {
    const { course, instructor, sections } = await createCourse({ lectures: [[60]] })
    const res = await api()
      .post("/api/v1/course/updateSection")
      .set(bearer(instructor))
      .send({ sectionName: "Renamed", sectionId: String(sections[0]._id), courseId: String(course._id) })

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      success: true,
      message: { _id: String(sections[0]._id), sectionName: "Renamed" },
      data: { _id: String(course._id), courseContent: [{ sectionName: "Renamed" }] },
    })
  })

  it("403 for an instructor who does not own the course (§1.3)", async () => {
    const { course, sections } = await createCourse({ lectures: [[60]] })
    const intruder = await createInstructor()
    const res = await api()
      .post("/api/v1/course/updateSection")
      .set(bearer(intruder))
      .send({ sectionName: "Hijacked", sectionId: String(sections[0]._id), courseId: String(course._id) })
    expect(res.status).toBe(403)
    expect(res.body).toEqual(NOT_OWNER)
    expect((await Section.findById(sections[0]._id)).sectionName).toBe("Section 1")
  })

  it("404 when the section belongs to a different course, even if the caller owns the named one", async () => {
    const instructor = await createInstructor()
    const { course: own } = await createCourse({ instructor })
    const { sections: foreign } = await createCourse({ lectures: [[60]] })
    const res = await api()
      .post("/api/v1/course/updateSection")
      .set(bearer(instructor))
      .send({ sectionName: "Hijacked", sectionId: String(foreign[0]._id), courseId: String(own._id) })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "Section not found" })
    expect((await Section.findById(foreign[0]._id)).sectionName).toBe("Section 1")
  })
})

describe("POST /api/v1/course/deleteSection", () => {
  it("200 deletes the section and its lectures and returns the course", async () => {
    const { course, instructor, sections, subSections } = await createCourse({ lectures: [[60, 60]] })
    const res = await api()
      .post("/api/v1/course/deleteSection")
      .set(bearer(instructor))
      .send({ sectionId: String(sections[0]._id), courseId: String(course._id) })

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      success: true,
      message: "Section deleted",
      data: { _id: String(course._id), courseContent: [] },
    })
    expect(await Section.findById(sections[0]._id)).toBeNull()
    expect(await SubSection.countDocuments({ _id: { $in: subSections.map((s) => s._id) } })).toBe(0)
  })

  it("404 for an unknown section", async () => {
    const { course, instructor, sections } = await createCourse({ lectures: [[60]] })
    await Section.deleteOne({ _id: sections[0]._id })
    const res = await api()
      .post("/api/v1/course/deleteSection")
      .set(bearer(instructor))
      .send({ sectionId: String(sections[0]._id), courseId: String(course._id) })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "Section not found" })
  })

  it("403 for an instructor who does not own the course (§1.3)", async () => {
    const { course, sections } = await createCourse({ lectures: [[60]] })
    const intruder = await createInstructor()
    const res = await api()
      .post("/api/v1/course/deleteSection")
      .set(bearer(intruder))
      .send({ sectionId: String(sections[0]._id), courseId: String(course._id) })
    expect(res.status).toBe(403)
    expect(res.body).toEqual(NOT_OWNER)
    expect(await Section.findById(sections[0]._id)).not.toBeNull()
    expect((await Course.findById(course._id)).courseContent).toHaveLength(1)
  })

  it("404 when the section belongs to a different course", async () => {
    const instructor = await createInstructor()
    const { course: own } = await createCourse({ instructor })
    const { sections: foreign } = await createCourse({ lectures: [[60]] })
    const res = await api()
      .post("/api/v1/course/deleteSection")
      .set(bearer(instructor))
      .send({ sectionId: String(foreign[0]._id), courseId: String(own._id) })
    expect(res.status).toBe(404)
    expect(await Section.findById(foreign[0]._id)).not.toBeNull()
  })
})

describe("POST /api/v1/course/addSubSection", () => {
  const submit = (user, fields, { video = true } = {}) => {
    let req = api().post("/api/v1/course/addSubSection").set(bearer(user))
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) req = req.field(key, value)
    }
    return video ? req.attach("video", VIDEO) : req
  }

  it("200 uploads the video and returns the section with lectures populated", async () => {
    const { instructor, sections } = await createCourse({ lectures: [[]] })
    const res = await submit(instructor, {
      sectionId: String(sections[0]._id),
      title: "Lecture A",
      description: "First",
    })

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      success: true,
      data: {
        _id: String(sections[0]._id),
        subSection: [
          {
            title: "Lecture A",
            description: "First",
            timeDuration: "125.5",
            videoUrl: expect.stringMatching(/^https:\/\/res\.cloudinary\.test\//),
          },
        ],
      },
    })
  })

  it("404 when a field is missing", async () => {
    const { instructor, sections } = await createCourse({ lectures: [[]] })
    const res = await submit(instructor, { sectionId: String(sections[0]._id), description: "x" })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "All Fields are Required" })
  })

  it("500 when the video file is missing", async () => {
    const { instructor, sections } = await createCourse({ lectures: [[]] })
    const res = await submit(
      instructor,
      { sectionId: String(sections[0]._id), title: "T", description: "D" },
      { video: false }
    )
    expect(res.status).toBe(500)
    expect(res.body).toMatchObject({ success: false, message: "Internal server error" })
  })

  it("403 for an instructor who does not own the course (§1.3)", async () => {
    const { sections } = await createCourse({ lectures: [[]] })
    const intruder = await createInstructor()
    const res = await submit(intruder, {
      sectionId: String(sections[0]._id),
      title: "Injected",
      description: "x",
    })
    expect(res.status).toBe(403)
    expect(res.body).toEqual(NOT_OWNER)
    expect((await Section.findById(sections[0]._id)).subSection).toHaveLength(0)
    expect(await SubSection.countDocuments()).toBe(0)
  })

  it("404 for a section that is not part of any course", async () => {
    const instructor = await createInstructor()
    const orphan = await Section.create({ sectionName: "Orphan", subSection: [] })
    const res = await submit(instructor, { sectionId: String(orphan._id), title: "T", description: "D" })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "Section not found" })
  })
})

describe("POST /api/v1/course/updateSubSection", () => {
  it("200 updates title/description and returns the section", async () => {
    const { instructor, sections, subSections } = await createCourse({ lectures: [[60]] })
    const res = await api()
      .post("/api/v1/course/updateSubSection")
      .set(bearer(instructor))
      .send({
        sectionId: String(sections[0]._id),
        subSectionId: String(subSections[0]._id),
        title: "New title",
        description: "New description",
      })

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      success: true,
      message: "Section updated successfully",
      data: { _id: String(sections[0]._id), subSection: [{ title: "New title", description: "New description" }] },
    })
  })

  it("replaces the video and duration when a new video is sent", async () => {
    const { instructor, sections, subSections } = await createCourse({ lectures: [[60]] })
    const res = await api()
      .post("/api/v1/course/updateSubSection")
      .set(bearer(instructor))
      .field("sectionId", String(sections[0]._id))
      .field("subSectionId", String(subSections[0]._id))
      .attach("video", VIDEO)
    expect(res.status).toBe(200)
    expect(res.body.data.subSection[0]).toMatchObject({
      timeDuration: "125.5",
      videoUrl: expect.stringMatching(/^https:\/\/res\.cloudinary\.test\//),
    })
  })

  it("404 for an unknown lecture", async () => {
    const { instructor, sections, subSections } = await createCourse({ lectures: [[60]] })
    await SubSection.deleteOne({ _id: subSections[0]._id })
    const res = await api()
      .post("/api/v1/course/updateSubSection")
      .set(bearer(instructor))
      .send({ sectionId: String(sections[0]._id), subSectionId: String(subSections[0]._id), title: "x" })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "SubSection not found" })
  })

  it("403 for an instructor who does not own the course (§1.3)", async () => {
    const { sections, subSections } = await createCourse({ lectures: [[60]] })
    const intruder = await createInstructor()
    const res = await api()
      .post("/api/v1/course/updateSubSection")
      .set(bearer(intruder))
      .send({ sectionId: String(sections[0]._id), subSectionId: String(subSections[0]._id), title: "Hijacked" })
    expect(res.status).toBe(403)
    expect(res.body).toEqual(NOT_OWNER)
    expect((await SubSection.findById(subSections[0]._id)).title).not.toBe("Hijacked")
  })

  it("404 when the lecture is not in the named section (own section, foreign lecture)", async () => {
    const instructor = await createInstructor()
    const { sections: own } = await createCourse({ instructor, lectures: [[60]] })
    const { subSections: foreign } = await createCourse({ lectures: [[60]] })
    const res = await api()
      .post("/api/v1/course/updateSubSection")
      .set(bearer(instructor))
      .send({ sectionId: String(own[0]._id), subSectionId: String(foreign[0]._id), title: "Hijacked" })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "SubSection not found" })
    expect((await SubSection.findById(foreign[0]._id)).title).not.toBe("Hijacked")
  })
})

describe("POST /api/v1/course/deleteSubSection", () => {
  it("200 deletes the lecture and returns the section", async () => {
    const { instructor, sections, subSections } = await createCourse({ lectures: [[60, 60]] })
    const res = await api()
      .post("/api/v1/course/deleteSubSection")
      .set(bearer(instructor))
      .send({ sectionId: String(sections[0]._id), subSectionId: String(subSections[0]._id) })

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      success: true,
      message: "SubSection deleted successfully",
      data: { _id: String(sections[0]._id), subSection: [{ _id: String(subSections[1]._id) }] },
    })
    expect(await SubSection.findById(subSections[0]._id)).toBeNull()
  })

  it("404 for an unknown lecture", async () => {
    const { instructor, sections, subSections } = await createCourse({ lectures: [[60]] })
    await SubSection.deleteOne({ _id: subSections[0]._id })
    const res = await api()
      .post("/api/v1/course/deleteSubSection")
      .set(bearer(instructor))
      .send({ sectionId: String(sections[0]._id), subSectionId: String(subSections[0]._id) })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "SubSection not found" })
  })

  it("403 for an instructor who does not own the course (§1.3)", async () => {
    const { sections, subSections } = await createCourse({ lectures: [[60]] })
    const intruder = await createInstructor()
    const res = await api()
      .post("/api/v1/course/deleteSubSection")
      .set(bearer(intruder))
      .send({ sectionId: String(sections[0]._id), subSectionId: String(subSections[0]._id) })
    expect(res.status).toBe(403)
    expect(res.body).toEqual(NOT_OWNER)
    expect(await SubSection.findById(subSections[0]._id)).not.toBeNull()
  })

  it("404 when the lecture is not in the named section", async () => {
    const instructor = await createInstructor()
    const { sections: own } = await createCourse({ instructor, lectures: [[60]] })
    const { subSections: foreign } = await createCourse({ lectures: [[60]] })
    const res = await api()
      .post("/api/v1/course/deleteSubSection")
      .set(bearer(instructor))
      .send({ sectionId: String(own[0]._id), subSectionId: String(foreign[0]._id) })
    expect(res.status).toBe(404)
    expect(await SubSection.findById(foreign[0]._id)).not.toBeNull()
  })
})
