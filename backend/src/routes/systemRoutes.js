const express = require("express");
const systemController = require("../controllers/systemController");

const router = express.Router();

router.get("/workers", systemController.getWorkers);
router.get("/metrics", systemController.getMetrics);
router.get("/incidents", systemController.getIncidents);
router.get("/incidents/:id", systemController.getIncidentById);
router.post("/incidents/:id/analyze", systemController.analyzeIncident);
router.patch("/incidents/:id/resolve", systemController.resolveIncident);

module.exports = router;
