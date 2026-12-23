const express = require("express");
const jobController = require("../controllers/jobController");

const router = express.Router();

router.post("/", jobController.createJob);
router.get("/", jobController.listJobs);
// CRITICAL: Register /dlq BEFORE /:id so Express doesn't treat "dlq" as a job ID.
router.get("/dlq", jobController.getDlqEntries);
router.get("/:id", jobController.getJobById);
router.patch("/:id/cancel", jobController.cancelJob);
router.post("/:id/replay", jobController.replayJob);
router.get("/:id/attempts", jobController.getJobAttempts);

module.exports = router;
