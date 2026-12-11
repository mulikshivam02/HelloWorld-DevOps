// Connects mongoose to this worker's database on the in-memory replica set and
// wipes every collection before each test. Indexes are kept (deleteMany, not drop).
const mongoose = require("mongoose")
const nodemailer = require("nodemailer")
const Razorpay = require("razorpay")
const { v2: cloudinary } = require("cloudinary")
const genai = require("@google/genai")

const uri = process.env.MONGO_TEST_URI
if (!uri || !/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(uri)) {
  throw new Error("Tests must run against mongodb-memory-server (MONGO_TEST_URI not set)")
}

beforeAll(async () => {
  await mongoose.connect(uri, { dbName: `jest_${process.env.JEST_WORKER_ID || "1"}` })
  // Models are registered by the test file's requires; make sure their indexes exist.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()))
})

beforeEach(async () => {
  const collections = await mongoose.connection.db.collections()
  await Promise.all(collections.map((collection) => collection.deleteMany({})))
  nodemailer.__reset()
  Razorpay.__reset()
  cloudinary.__reset()
  genai.__reset()
})

afterAll(async () => {
  await mongoose.disconnect()
})
