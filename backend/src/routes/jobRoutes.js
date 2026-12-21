const express = require("express");
const jobController = require("../controllers/jobController");

const router = express.Router();

router.post("/", jobController.createJob);
router.get("/", jobController.listJobs);
router.get("/:id", jobController.getJobById);
router.patch("/:id/cancel", jobController.cancelJob);
router.get("/:id/attempts", jobController.getJobAttempts);

module.exports = router;
