const mongoose = require("mongoose")

// Define the Courses schema
const coursesSchema = new mongoose.Schema({
  courseName: { type: String },
  courseDescription: { type: String },
  instructor: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    ref: "user",
  },
  whatYouWillLearn: {
    type: String,
  },
  courseContent: [
    {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Section",
    },
  ],
  ratingAndReviews: [
    {
      type: mongoose.Schema.Types.ObjectId,
      ref: "RatingAndReview",
    },
  ],
  price: {
    type: Number,
  },
  thumbnail: {
    type: String,
  },
  tag: {
    type: [String],
    required: true,
  },
  category: {
    type: mongoose.Schema.Types.ObjectId,
    // required: true,
    ref: "Category",
  },
  studentsEnroled: [
    {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: "user",
    },
  ],
  instructions: {
    type: [String],
  },
  // Archived (D7): hidden from the catalog and not purchasable, but enrolled
  // students keep access. Set when an instructor deletes a course that has enrollments.
  status: {
    type: String,
    enum: ["Draft", "Published", "Archived"],
  },
  createdAt: { type: Date, default: Date.now },
  // Expand fields (plan Phase 0, §8): maintained by the course module's listeners
  // (enrollment.created/revoked, rating.summary_changed) and backfilled by
  // scripts/migrations/phase-0-enrollments.js. Clients use these instead of
  // studentsEnroled.length / ratingAndReviews, which are removed in Phase 5.
  enrolledCount: { type: Number, default: 0 },
  ratingAvg: { type: Number, default: 0 },
  ratingCount: { type: Number, default: 0 },
})

// Export the Courses model
module.exports = mongoose.model("Course", coursesSchema)
