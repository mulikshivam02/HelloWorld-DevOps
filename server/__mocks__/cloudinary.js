// Test double for the Cloudinary SDK: uploads return a fake secure_url and duration.
// Used automatically by Jest for require("cloudinary").
let counter = 0

const defaultUpload = async (filePath, options = {}) => {
  counter += 1
  return {
    public_id: `${options.folder || "test"}/asset-${counter}`,
    secure_url: `https://res.cloudinary.test/${options.folder || "test"}/asset-${counter}`,
    duration: 125.5,
    resource_type: options.resource_type || "image",
  }
}

const upload = jest.fn(defaultUpload)
const config = jest.fn()

module.exports = {
  v2: {
    config,
    uploader: { upload },
    __reset() {
      counter = 0
      upload.mockReset()
      upload.mockImplementation(defaultUpload)
    },
  },
}
