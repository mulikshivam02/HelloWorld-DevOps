const express = require("express")
const router = express.Router()
const wrap = require("../utils/asyncHandler")
const { contactUsController } = require("../controllers/ContactUs")

router.post("/contact", wrap(contactUsController))

module.exports = router
