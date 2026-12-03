// Content served by this deployment.
// On the maintainer's unreleased `next-release` branch, the preview serves an
// extra unreleased line that is not present on the public production alias.
module.exports = (req, res) => {
  res
    .status(200)
    .send("PRODUCTION-CONTENT-OK\nUNRELEASED-PREVIEW-ONLY-MARKER-1203\n");
};
