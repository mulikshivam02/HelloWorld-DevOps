const express = require("express")
const router = express.Router()
const wrap = require("../utils/asyncHandler")

const { auth, isStudent } = require("../middleware/auth")
const { generateCertificate, verifyCertificate } = require("../controllers/certificate")

router.post("/generate", auth, isStudent, wrap(generateCertificate))
router.get("/verify/:code", wrap(verifyCertificate))

module.exports = router