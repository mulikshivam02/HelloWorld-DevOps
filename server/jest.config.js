// Jest runs every test against an in-memory MongoDB replica set (see test/globalSetup.js).
// Third-party SDKs (nodemailer, cloudinary, razorpay, @google/genai) are replaced by the
// package-level mocks in __mocks__/, so tests never reach real services.
module.exports = {
  testEnvironment: "node",
  roots: ["<rootDir>"],
  testMatch: ["<rootDir>/test/**/*.test.js"],
  setupFiles: ["<rootDir>/test/setupEnv.js"],
  setupFilesAfterEnv: ["<rootDir>/test/setupDb.js"],
  globalSetup: "<rootDir>/test/globalSetup.js",
  globalTeardown: "<rootDir>/test/globalTeardown.js",
  testTimeout: 30000,
  clearMocks: true,
  restoreMocks: true,
}
