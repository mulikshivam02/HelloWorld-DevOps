// scripts/migrations/phase-0-enrollments.js against synthetic legacy data.
const mongoose = require("mongoose")

const Course = require("../../modules/course/models/Course")
const User = require("../../modules/identity/models/User")
const Enrollment = require("../../modules/enrollment/models/Enrollment")
const CourseProgress = require("../../modules/enrollment/models/CourseProgress")
const { run } = require("../../../scripts/migrations/phase-0-enrollments")
const {
  createStudent,
  createInstructor,
  createCourse,
  createSubSection,
  createReview,
} = require("../factories")

const silent = () => {}
const oid = () => new mongoose.Types.ObjectId()

// Legacy data as the pre-Phase-0 app wrote it: rosters, User.courses, progress records
// (including a duplicate), and some references to deleted users/courses.
async function seedLegacyData() {
  // Duplicate progress records are only possible without the new unique index.
  await CourseProgress.collection.dropIndex("userId_1_courseID_1").catch(() => {})

  const instructor = await createInstructor()
  const { course: a } = await createCourse({ instructor })
  const { course: b } = await createCourse({ instructor })
  const s1 = await createStudent()
  const s2 = await createStudent()
  const s3 = await createStudent()
  const v1 = await createSubSection()
  const v2 = await createSubSection()
  const deletedUser = oid()
  const deletedCourse = oid()

  // Course A roster: s1, s2 and a deleted user. Course B roster: nobody.
  await Course.updateOne({ _id: a._id }, { studentsEnroled: [s1._id, s2._id, deletedUser] })
  // s1 is also listed in User.courses (with a deleted course); s3 only there (course B).
  await User.updateOne({ _id: s1._id }, { courses: [a._id, deletedCourse] })
  await User.updateOne({ _id: s3._id }, { courses: [b._id] })
  // The instructor's User.courses lists authored courses, which are not enrollments.
  await User.updateOne({ _id: instructor._id }, { courses: [a._id, b._id] })

  // Two progress records for (s1, A); none for s2 or s3.
  const older = await CourseProgress.collection.insertOne({
    _id: new mongoose.Types.ObjectId(Math.floor(new Date("2026-03-01").getTime() / 1000)),
    courseID: a._id,
    userId: s1._id,
    completedVideos: [v1._id],
  })
  await CourseProgress.collection.insertOne({
    courseID: a._id,
    userId: s1._id,
    completedVideos: [v1._id, v2._id],
  })

  // Two reviews of course A (ratingAvg 4.5, ratingCount 2), none of course B.
  await createReview({ user: s1, course: a, rating: 4 })
  await createReview({ user: s2, course: a, rating: 5 })

  return { a, b, s1, s2, s3, instructor, v1, v2, olderProgressId: older.insertedId }
}

describe("scripts/migrations/phase-0-enrollments", () => {
  afterAll(async () => {
    await CourseProgress.syncIndexes()
  })

  it("--dry-run reports what it would do and writes nothing", async () => {
    await seedLegacyData()
    const before = {
      enrollments: await Enrollment.countDocuments(),
      progress: await CourseProgress.countDocuments(),
    }

    const report = await run({ db: mongoose.connection.db, dryRun: true, log: silent })

    expect(report).toEqual({
      pairsFromCourses: 3,
      pairsFromUsers: 3,
      uniquePairs: 5, // (s1,A) (s2,A) (deletedUser,A) (s1,deletedCourse) (s3,B)
      danglingSkipped: 2,
      enrollmentsExisting: 0,
      enrollmentsCreated: 3,
      duplicateProgressRemoved: 1,
      progressCreated: 2,
      rosterEntriesAdded: 1,
      courseCountersUpdated: 2,
    })
    expect(await Enrollment.countDocuments()).toBe(before.enrollments)
    expect(await CourseProgress.countDocuments()).toBe(before.progress)
  })

  it("creates enrollments, merges duplicate progress, fixes rosters, and is idempotent", async () => {
    const { a, b, s1, s2, s3, instructor, v1, v2, olderProgressId } = await seedLegacyData()

    await run({ db: mongoose.connection.db, dryRun: false, log: silent })

    const pairs = (await Enrollment.find()).map((e) => `${e.userId}:${e.courseId}`).sort()
    expect(pairs).toEqual([`${s1._id}:${a._id}`, `${s2._id}:${a._id}`, `${s3._id}:${b._id}`].sort())
    expect(await Enrollment.countDocuments({ userId: instructor._id })).toBe(0)
    const s1Enrollment = await Enrollment.findOne({ userId: s1._id, courseId: a._id })
    expect(s1Enrollment).toMatchObject({ status: "active", orderId: null })
    // Dated by the oldest progress record of the pair.
    expect(s1Enrollment.enrolledAt.toISOString()).toBe(olderProgressId.getTimestamp().toISOString())

    // Duplicate progress merged into the oldest record, keeping every completed lecture.
    const s1Progress = await CourseProgress.find({ userId: s1._id, courseID: a._id })
    expect(s1Progress).toHaveLength(1)
    expect(String(s1Progress[0]._id)).toBe(String(olderProgressId))
    expect(s1Progress[0].completedVideos.map(String).sort()).toEqual([String(v1._id), String(v2._id)].sort())
    // Missing progress records created.
    expect(await CourseProgress.countDocuments({ userId: s2._id, courseID: a._id })).toBe(1)
    expect(await CourseProgress.countDocuments({ userId: s3._id, courseID: b._id })).toBe(1)
    // s3 was only in User.courses: added to the legacy roster.
    expect((await Course.findById(b._id)).studentsEnroled.map(String)).toEqual([String(s3._id)])

    // Expand fields backfilled.
    expect(await Course.findById(a._id).lean()).toMatchObject({
      enrolledCount: 2,
      ratingAvg: 4.5,
      ratingCount: 2,
    })
    expect(await Course.findById(b._id).lean()).toMatchObject({
      enrolledCount: 1,
      ratingAvg: 0,
      ratingCount: 0,
    })

    // The unique indexes exist now.
    const progressIndexes = await CourseProgress.collection.indexes()
    expect(progressIndexes.find((i) => i.name === "userId_1_courseID_1")).toMatchObject({ unique: true })

    // Second run: nothing left to do.
    const again = await run({ db: mongoose.connection.db, dryRun: false, log: silent })
    expect(again).toMatchObject({
      enrollmentsExisting: 3,
      enrollmentsCreated: 0,
      duplicateProgressRemoved: 0,
      progressCreated: 0,
      rosterEntriesAdded: 0,
      courseCountersUpdated: 0,
    })
    expect(await Enrollment.countDocuments()).toBe(3)
  })

  it("migrated students get access through the app", async () => {
    const { a, s2 } = await seedLegacyData()
    await run({ db: mongoose.connection.db, dryRun: false, log: silent })

    const { api, bearer } = require("../helpers")
    const res = await api()
      .post("/api/v1/course/getFullCourseDetails")
      .set(bearer(s2))
      .send({ courseId: String(a._id) })
    expect(res.status).toBe(200)
  })
})
