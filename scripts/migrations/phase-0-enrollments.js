#!/usr/bin/env node
// Phase 0 migration: builds the `enrollments` collection (the new source of truth for
// "is this student enrolled") from the legacy data, Course.studentsEnroled ∪ User.courses
// of Student accounts. See docs/runbooks/phase-0-enrollments.md.
//
//   MONGODB_URL=mongodb://localhost:27018/test node scripts/migrations/phase-0-enrollments.js --dry-run
//   MONGODB_URL=mongodb://localhost:27018/test node scripts/migrations/phase-0-enrollments.js
//
// It is idempotent: running it again creates nothing new. It also
//  - merges duplicate courseprogresses records (same student + course) so the new unique
//    index can be built, and creates any missing progress record;
//  - adds students found only in User.courses to Course.studentsEnroled (the legacy
//    roster is still written in Phase 0);
//  - skips (and counts) references to users or courses that no longer exist;
//  - sets the expand fields on every course: enrolledCount (active enrollments),
//    ratingAvg and ratingCount (from ratingandreviews);
//  - creates the indexes the app's models declare.
// Instructors' User.courses lists the courses they wrote, not enrollments, so only
// Student accounts are read. It prints counts only: never names, emails or ids.

const path = require("path")

const key = (userId, courseId) => `${userId}:${courseId}`

async function run({ db, dryRun = true, log = console.log, now = () => new Date() }) {
  const courses = db.collection("courses")
  const users = db.collection("users")
  const enrollments = db.collection("enrollments")
  const progress = db.collection("courseprogresses")

  const report = {
    pairsFromCourses: 0,
    pairsFromUsers: 0,
    uniquePairs: 0,
    danglingSkipped: 0,
    enrollmentsExisting: 0,
    enrollmentsCreated: 0,
    duplicateProgressRemoved: 0,
    progressCreated: 0,
    rosterEntriesAdded: 0,
    courseCountersUpdated: 0,
  }

  // 1. Legacy enrollment pairs
  const pairs = new Map()
  const add = (userId, courseId) => {
    if (!userId || !courseId) return
    const k = key(userId, courseId)
    if (!pairs.has(k)) pairs.set(k, { userId, courseId, inRoster: false })
    return pairs.get(k)
  }
  for await (const course of courses.find(
    { studentsEnroled: { $exists: true, $ne: [] } },
    { projection: { studentsEnroled: 1 } }
  )) {
    for (const userId of course.studentsEnroled) {
      report.pairsFromCourses += 1
      const pair = add(userId, course._id)
      if (pair) pair.inRoster = true
    }
  }
  for await (const user of users.find(
    { accountType: "Student", courses: { $exists: true, $ne: [] } },
    { projection: { courses: 1 } }
  )) {
    for (const courseId of user.courses) {
      report.pairsFromUsers += 1
      add(user._id, courseId)
    }
  }
  report.uniquePairs = pairs.size

  // 2. Skip references to deleted users or courses
  const idsOf = async (collection, ids) =>
    new Set(
      (await collection.find({ _id: { $in: ids } }, { projection: { _id: 1 } }).toArray()).map(
        (doc) => String(doc._id)
      )
    )
  const all = [...pairs.values()]
  const existingUsers = await idsOf(users, all.map((p) => p.userId))
  const existingCourses = await idsOf(courses, all.map((p) => p.courseId))
  const valid = all.filter(
    (p) => existingUsers.has(String(p.userId)) && existingCourses.has(String(p.courseId))
  )
  report.danglingSkipped = all.length - valid.length

  // 3. Merge duplicate progress records (keep the oldest, union the completed lectures)
  const duplicates = await progress
    .aggregate([
      {
        $group: {
          _id: { userId: "$userId", courseID: "$courseID" },
          ids: { $push: "$_id" },
          videos: { $push: "$completedVideos" },
          count: { $sum: 1 },
        },
      },
      { $match: { count: { $gt: 1 } } },
    ])
    .toArray()
  for (const group of duplicates) {
    const ids = [...group.ids].sort((a, b) => String(a).localeCompare(String(b)))
    const [keep, ...remove] = ids
    const merged = new Map()
    for (const list of group.videos) for (const id of list || []) merged.set(String(id), id)
    report.duplicateProgressRemoved += remove.length
    if (!dryRun) {
      await progress.updateOne({ _id: keep }, { $set: { completedVideos: [...merged.values()] } })
      await progress.deleteMany({ _id: { $in: remove } })
    }
  }

  // 4. Enrollments, progress records and the legacy roster
  const enrollmentDocs = await enrollments
    .find({}, { projection: { userId: 1, courseId: 1, status: 1 } })
    .toArray()
  const existingEnrollments = new Set(enrollmentDocs.map((e) => key(e.userId, e.courseId)))
  // (courseId, userId) of every enrollment that is active after this run
  const activeEnrollments = new Map()
  for (const e of enrollmentDocs) {
    if (e.status === "active") activeEnrollments.set(key(e.userId, e.courseId), e.courseId)
  }
  for (const pair of valid) {
    const k = key(pair.userId, pair.courseId)
    if (!existingEnrollments.has(k)) activeEnrollments.set(k, pair.courseId)
  }
  const progressByPair = new Map()
  for (const p of await progress
    .find({}, { projection: { userId: 1, courseID: 1 } })
    .sort({ _id: 1 })
    .toArray()) {
    const k = key(p.userId, p.courseID)
    if (!progressByPair.has(k)) progressByPair.set(k, p)
  }

  const enrollmentWrites = []
  const progressWrites = []
  const rosterWrites = []
  for (const pair of valid) {
    const k = key(pair.userId, pair.courseId)
    const existingProgress = progressByPair.get(k)

    if (existingEnrollments.has(k)) {
      report.enrollmentsExisting += 1
    } else {
      // The progress record is created at enrollment, so its id dates the enrollment.
      const enrolledAt = existingProgress ? existingProgress._id.getTimestamp() : now()
      enrollmentWrites.push({
        updateOne: {
          filter: { userId: pair.userId, courseId: pair.courseId },
          update: {
            $setOnInsert: {
              userId: pair.userId,
              courseId: pair.courseId,
              orderId: null,
              status: "active",
              enrolledAt,
              __v: 0,
            },
          },
          upsert: true,
        },
      })
    }

    if (!existingProgress) {
      progressWrites.push({
        updateOne: {
          filter: { userId: pair.userId, courseID: pair.courseId },
          update: { $setOnInsert: { completedVideos: [], __v: 0 } },
          upsert: true,
        },
      })
    }

    if (!pair.inRoster) {
      rosterWrites.push({
        updateOne: {
          filter: { _id: pair.courseId },
          update: { $addToSet: { studentsEnroled: pair.userId } },
        },
      })
    }
  }
  report.enrollmentsCreated = enrollmentWrites.length
  report.progressCreated = progressWrites.length
  report.rosterEntriesAdded = rosterWrites.length

  // 5. Expand fields on every course: enrolledCount, ratingAvg, ratingCount
  const enrolledByCourse = new Map()
  for (const courseId of activeEnrollments.values()) {
    enrolledByCourse.set(String(courseId), (enrolledByCourse.get(String(courseId)) || 0) + 1)
  }
  const ratingsByCourse = new Map(
    (
      await db
        .collection("ratingandreviews")
        .aggregate([
          { $group: { _id: "$course", ratingAvg: { $avg: "$rating" }, ratingCount: { $sum: 1 } } },
        ])
        .toArray()
    ).map((r) => [String(r._id), r])
  )
  const counterWrites = []
  for await (const course of courses.find(
    {},
    { projection: { enrolledCount: 1, ratingAvg: 1, ratingCount: 1 } }
  )) {
    const id = String(course._id)
    const rating = ratingsByCourse.get(id)
    const desired = {
      enrolledCount: enrolledByCourse.get(id) || 0,
      ratingAvg: rating ? rating.ratingAvg : 0,
      ratingCount: rating ? rating.ratingCount : 0,
    }
    if (Object.entries(desired).some(([field, value]) => course[field] !== value)) {
      counterWrites.push({ updateOne: { filter: { _id: course._id }, update: { $set: desired } } })
    }
  }
  report.courseCountersUpdated = counterWrites.length

  if (!dryRun) {
    if (enrollmentWrites.length) await enrollments.bulkWrite(enrollmentWrites, { ordered: false })
    if (progressWrites.length) await progress.bulkWrite(progressWrites, { ordered: false })
    if (rosterWrites.length) await courses.bulkWrite(rosterWrites, { ordered: false })
    if (counterWrites.length) await courses.bulkWrite(counterWrites, { ordered: false })

    // 6. The indexes the models declare (after the duplicate merge)
    await enrollments.createIndex({ userId: 1, courseId: 1 }, { unique: true })
    await enrollments.createIndex({ courseId: 1, status: 1 })
    await progress.createIndex({ userId: 1, courseID: 1 }, { unique: true })
  }

  log(`${dryRun ? "[dry run] would apply" : "applied"}: ${JSON.stringify(report, null, 2)}`)
  return report
}

function argValue(args, name) {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}

async function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes("--dry-run")
  const uri = argValue(args, "--uri") || process.env.MONGODB_URL
  if (!uri) {
    console.error(
      "Usage: MONGODB_URL=<uri> node scripts/migrations/phase-0-enrollments.js [--dry-run]\n" +
        "   or: node scripts/migrations/phase-0-enrollments.js --uri <uri> [--dry-run]"
    )
    process.exit(2)
  }

  // Use the MongoDB driver that ships with the server's mongoose (no root dependencies).
  const { createRequire } = require("module")
  const requireFromServer = createRequire(path.join(__dirname, "..", "..", "server", "package.json"))
  const { MongoClient } = requireFromServer("mongoose").mongo

  const client = new MongoClient(uri)
  await client.connect()
  try {
    const db = client.db()
    // The URI may contain credentials, so only the database name is printed.
    console.log(`Database: ${db.databaseName}${dryRun ? " (dry run, no writes)" : ""}`)
    await run({ db, dryRun })
  } finally {
    await client.close()
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Migration failed: ${error.message}`)
    process.exit(1)
  })
}

module.exports = { run }
