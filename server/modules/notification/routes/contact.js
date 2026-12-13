const express = require("express")
const router = express.Router()
const wrap = require("../../../lib/asyncHandler")
const { contactUsController } = require("../controllers/contact")

router.post("/contact", wrap(contactUsController))

module.exports = router
