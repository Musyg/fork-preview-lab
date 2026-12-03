// Minimal state route. POST or PUT stores a value, GET returns what is stored.
// The route performs no authentication of its own: the only access control in
// front of it is Vercel Deployment Protection.
const fs = require("fs");
const FILE = "/tmp/state.json";

module.exports = async (req, res) => {
  // x-vercel-id identifies the request, not the instance that served it.
  const requestId = req.headers["x-vercel-id"] || null;
  if (req.method === "POST" || req.method === "PUT") {
    let body = "";
    for await (const chunk of req) body += chunk;
    let value = body;
    try { value = JSON.parse(body).value; } catch (e) {}
    const record = { value, writtenAt: new Date().toISOString(), requestId };
    fs.writeFileSync(FILE, JSON.stringify(record));
    return res.status(200).json({ ok: true, method: req.method, stored: record });
  }
  let current = null;
  try { current = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (e) {}
  return res.status(200).json({ method: req.method, requestId, current });
};
