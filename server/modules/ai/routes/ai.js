const express = require("express");
const router = express.Router();
const wrap = require("../../../lib/asyncHandler");

const { summarizeVideo } = require("../controllers/ai");
const { auth, isStudent } = require("../../../lib/auth");

router.post(
    "/summarize-video",
    auth,
    isStudent,
    wrap(summarizeVideo)
);

module.exports = router;
