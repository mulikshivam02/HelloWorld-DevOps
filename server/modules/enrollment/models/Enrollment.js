const mongoose = require("mongoose")

// The source of truth for "is this student enrolled in this course" (plan §3).
// Backfilled from Course.studentsEnroled ∪ User.courses by
// scripts/migrations/phase-0-enrollments.js.
const enrollmentSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true },
  courseId: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
  // Razorpay order id for now; becomes the Order id when payment gets its own
  // Order model (Phase 4b). null for backfilled enrollments.
  orderId: { type: String, default: null },
  status: { type: String, enum: ["active", "revoked"], default: "active" },
  enrolledAt: { type: Date, default: Date.now },
})

enrollmentSchema.index({ userId: 1, courseId: 1 }, { unique: true })
enrollmentSchema.index({ courseId: 1, status: 1 })

module.exports = mongoose.model("Enrollment", enrollmentSchema)
