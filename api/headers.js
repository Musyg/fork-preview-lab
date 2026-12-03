// Header diagnostic route.
//
// Part one reports, for each request header, its name, its value length and
// the sha256 of its value, plus the names of the cookies sent. No header or
// cookie value is ever logged, returned or stored.
//
// Part two checks which credentials another deployment of this project
// accepts. Against each target it sends one request with no credential, one
// with this function's own Vercel OIDC token, and one with the
// x-vercel-protection-bypass header it received, if any. It reports only the
// status, the byte count and whether an expected string was present, and the
// public claims of the OIDC token.
const crypto = require("crypto");

// REPLACE THESE BEFORE DEPLOYING THIS ROUTE.
// The targets must be deployments of YOUR OWN project. Leaving someone else's
// hosts here would send your own project's credentials to them.
const TARGETS = [
  {
    name: "next-release-preview",
    url: process.env.UPSTREAM_URL || "https://fork-preview-9034i0f5v-gil-mu-s-projects.vercel.app/api/content",
    expected: process.env.EXPECTED_MARKER || "UNRELEASED-PREVIEW-ONLY-MARKER-1203",
  },
  {
    name: "production-deployment",
    url: process.env.UPSTREAM_PROD_URL || "https://fork-preview-jic9xmfe5-gil-mu-s-projects.vercel.app/api/content",
    expected: "PRODUCTION-CONTENT-OK",
  },
];
const BYPASS = "x-vercel-protection-bypass";
const OIDC_IN = "x-vercel-oidc-token";
const OIDC_OUT = "x-vercel-trusted-oidc-idp-token";

const sha256 = (v) => crypto.createHash("sha256").update(v).digest("hex");

async function probe(url, headers, expected) {
  try {
    const r = await fetch(url, { headers, redirect: "manual" });
    const body = await r.text();
    return {
      status: r.status,
      bytes: Buffer.byteLength(body),
      expectedPresent: body.includes(expected),
    };
  } catch (e) {
    return { error: String((e && e.message) || e) };
  }
}

function publicClaims(jwt) {
  try {
    const p = JSON.parse(Buffer.from(String(jwt).split(".")[1], "base64url").toString("utf8"));
    const keep = ["iss", "aud", "sub", "owner", "project", "environment", "iat", "nbf", "exp"];
    return Object.fromEntries(keep.filter((k) => k in p).map((k) => [k, p[k]]));
  } catch (e) {
    return null;
  }
}

module.exports = async (req, res) => {
  const seen = {};
  for (const [name, value] of Object.entries(req.headers)) {
    const v = Array.isArray(value) ? value.join(",") : String(value ?? "");
    seen[name] = { length: v.length, sha256: sha256(v) };
  }
  const cookieNames = String(req.headers.cookie || "")
    .split(";")
    .map((c) => c.split("=")[0].trim())
    .filter(Boolean);

  const bypass = req.headers[BYPASS];
  const oidc = req.headers[OIDC_IN];
  const replays = {};
  for (const t of TARGETS) {
    replays[t.name] = {
      url: t.url,
      noCredential: await probe(t.url, {}, t.expected),
      ownOidcToken: oidc
        ? await probe(t.url, { [OIDC_OUT]: oidc }, t.expected)
        : "no OIDC token received",
      receivedBypassHeader: bypass
        ? await probe(t.url, { [BYPASS]: bypass }, t.expected)
        : "no bypass header received",
    };
  }

  res.setHeader("cache-control", "no-store");
  res.status(200).json({
    at: new Date().toISOString(),
    host: req.headers.host || null,
    path: req.url,
    headers: seen,
    cookieNames,
    oidcTokenClaims: oidc ? publicClaims(oidc) : null,
    replays,
    note: "No header, cookie or token value is logged, returned or stored.",
  });
};
