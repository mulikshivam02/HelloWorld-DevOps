const express = require("express");
const router = express.Router();
const wrap = require("../utils/asyncHandler");

const { summarizeVideo } = require("../controllers/AI");
const { auth, isStudent } = require("../middleware/auth");

router.post(
    "/summarize-video",
    auth,
    isStudent,
    wrap(summarizeVideo)
);

module.exports = router;
