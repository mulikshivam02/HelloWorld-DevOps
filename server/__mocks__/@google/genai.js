// Test double for @google/genai: file upload is immediately ACTIVE and
// generateContent returns a fixed summary. Used automatically by Jest.
const defaults = {
  upload: async ({ config }) => ({
    name: "files/test-video",
    uri: "https://generativelanguage.test/files/test-video",
    mimeType: config?.mimeType || "video/mp4",
    state: "ACTIVE",
  }),
  get: async ({ name }) => ({ name, state: "ACTIVE" }),
  delete: async () => ({}),
  generateContent: async () => ({ text: "## 1. Overview\nTest summary of the lecture." }),
}

const files = {
  upload: jest.fn(defaults.upload),
  get: jest.fn(defaults.get),
  delete: jest.fn(defaults.delete),
}
const models = { generateContent: jest.fn(defaults.generateContent) }

class GoogleGenAI {
  constructor(options) {
    this.apiKey = options?.apiKey
    this.files = files
    this.models = models
  }
}

module.exports = {
  GoogleGenAI,
  createUserContent: (parts) => ({ role: "user", parts }),
  createPartFromUri: (uri, mimeType) => ({ fileData: { fileUri: uri, mimeType } }),
  __files: files,
  __models: models,
  __reset() {
    for (const key of ["upload", "get", "delete"]) {
      files[key].mockReset()
      files[key].mockImplementation(defaults[key])
    }
    models.generateContent.mockReset()
    models.generateContent.mockImplementation(defaults.generateContent)
  },
}
