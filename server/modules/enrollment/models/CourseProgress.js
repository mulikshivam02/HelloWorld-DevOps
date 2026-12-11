const mongoose = require("mongoose")

const courseProgress = new mongoose.Schema({
  courseID: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Course",
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "user",
  },
  completedVideos: [
    {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SubSection",
    },
  ],
})

// One progress record per student and course. The phase-0 migration merges any
// existing duplicates before this index is built.
courseProgress.index({ userId: 1, courseID: 1 }, { unique: true })

module.exports = mongoose.model("courseProgress", courseProgress)
