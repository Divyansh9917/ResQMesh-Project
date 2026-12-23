const systemService = require("../services/systemService");

async function getWorkers(req, res) {
  const data = await systemService.getWorkers();
  return res.status(200).json({ data });
}

async function getMetrics(req, res) {
  const data = await systemService.getSystemMetrics();
  return res.status(200).json({ data });
}

async function getIncidents(req, res) {
  const { status, type, limit } = req.query;
  const data = await systemService.getIncidents({ status, type, limit });
  return res.status(200).json({ data });
}

async function getIncidentById(req, res) {
  const data = await systemService.getIncidentById(req.params.id);
  return res.status(200).json({ data });
}

async function analyzeIncident(req, res) {
  const data = await systemService.analyzeIncidentById(req.params.id);
  return res.status(200).json({ data });
}

async function resolveIncident(req, res) {
  const resolutionNote =
    req.body && typeof req.body.resolutionNote === "string"
      ? req.body.resolutionNote
      : "";
  const data = await systemService.resolveIncidentById(
    req.params.id,
    resolutionNote
  );
  return res.status(200).json({ data });
}

module.exports = {
  getWorkers,
  getMetrics,
  getIncidents,
  getIncidentById,
  analyzeIncident,
  resolveIncident,
};
