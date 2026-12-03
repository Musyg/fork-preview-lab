// Header diagnostic route.
//
// Part one reports, for each request header, its name, its value length and
// the sha256 of its value, plus the names of the cookies sent and the public
// claims of the tokens received. No header, cookie or token value is ever
// logged, returned or stored.
//
// Part two checks which credentials other deployments accept. Against each
// target it sends one request with no credential, one with this function's
// own Vercel OIDC token, one with the x-vercel-protection-bypass header it
// received, if any, and one with the _vercel_jwt cookie it received, if any.
// It reports only the status, the byte count and whether an expected string
// was present.
const crypto = require("crypto");

// REPLACE THESE BEFORE DEPLOYING THIS ROUTE.
// The targets must be deployments of YOUR OWN projects. Leaving someone else's
// hosts here would send your own credentials to them.
const TARGETS = [
  {
    name: "same-project-next-release-preview",
    url: "https://fork-preview-9034i0f5v-gil-mu-s-projects.vercel.app/api/content",
    expected: "UNRELEASED-PREVIEW-ONLY-MARKER-1203",
  },
  {
    name: "same-project-production-deployment",
    url: "https://fork-preview-jic9xmfe5-gil-mu-s-projects.vercel.app/api/content",
    expected: "PRODUCTION-CONTENT-OK",
  },
  {
    name: "other-project-protected-deployment",
    url: "https://header-echo-demo-jpjeb9y8g-gil-mu-s-projects.vercel.app/api/state",
    expected: "\"current\"",
  },
];
const BYPASS = "x-vercel-protection-bypass";
const OIDC_IN = "x-vercel-oidc-token";
const OIDC_OUT = "x-vercel-trusted-oidc-idp-token";
const SSO_COOKIE = "_vercel_jwt";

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

// Public claims only. The signature and the token itself are never returned.
function publicClaims(jwt, keep) {
  try {
    const p = JSON.parse(Buffer.from(String(jwt).split(".")[1], "base64url").toString("utf8"));
    if (!keep) return { claimNames: Object.keys(p) };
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
  const cookies = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) cookies[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  const ssoCookie = cookies[SSO_COOKIE];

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
      receivedSsoCookie: ssoCookie
        ? await probe(t.url, { cookie: `${SSO_COOKIE}=${ssoCookie}` }, t.expected)
        : "no _vercel_jwt cookie received",
    };
  }

  res.setHeader("cache-control", "no-store");
  res.status(200).json({
    at: new Date().toISOString(),
    host: req.headers.host || null,
    path: req.url,
    headers: seen,
    cookieNames: Object.keys(cookies),
    ssoCookie: ssoCookie
      ? {
          length: ssoCookie.length,
          sha256: sha256(ssoCookie),
          claimNames: (publicClaims(ssoCookie) || {}).claimNames || null,
          claims: publicClaims(ssoCookie, ["iss", "aud", "sub", "iat", "nbf", "exp", "scope", "projectId", "deploymentId", "ownerId", "teamId"]),
        }
      : null,
    oidcTokenClaims: oidc
      ? publicClaims(oidc, ["iss", "aud", "sub", "owner", "project", "environment", "iat", "nbf", "exp"])
      : null,
    replays,
    note: "No header, cookie or token value is logged, returned or stored.",
  });
};
