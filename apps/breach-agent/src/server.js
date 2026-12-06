/**
 * HTTP server for the Breach Clock remote agent.
 *
 * Every A2A request must carry a valid Forge Invocation Token (FIT): an RS256 JWT signed by
 * Forge, issued for this app (audience = the app ARI). Requests without one are refused
 * before any agent code runs. The tokens Forge forwards (app system token, user token) are
 * attached to the request for the agent's callbacks and are never logged.
 *
 * The A2A wiring follows Atlassian's explore-forge-remote-agent sample (Apache-2.0).
 */
import express from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { DefaultRequestHandler, InMemoryTaskStore } from "@a2a-js/sdk/server";
import { jsonRpcHandler } from "@a2a-js/sdk/server/express";
import { createBreachAgent } from "./agent.js";

export const FORGE_JWKS_URL = "https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json";

/** Express middleware: verify the FIT and attach `req.forge`. */
export function forgeAuth({ appId, jwks, log = () => {}, allowedEnvironments = [] }) {
  if (!appId) throw new Error("FORGE_APP_ID is required");
  const audience = `ari:cloud:ecosystem::app/${appId}`;
  return async (req, res, next) => {
    const m = /^Bearer\s+(\S+)$/.exec(req.headers.authorization || "");
    if (!m) {
      log({ event: "auth-refused", reason: "no-token" });
      return res.status(401).json({ error: "A Forge Invocation Token is required" });
    }
    let fit;
    try {
      ({ payload: fit } = await jwtVerify(m[1], jwks, { issuer: "forge/invocation-token", audience, algorithms: ["RS256"] }));
    } catch (e) {
      log({ event: "auth-refused", reason: e.code || e.name });
      return res.status(401).json({ error: "The Forge Invocation Token is not valid" });
    }
    const environment = fit.app?.environment?.id || null;
    if (allowedEnvironments.length && !allowedEnvironments.includes(environment)) {
      log({ event: "auth-refused", reason: "environment" });
      return res.status(403).json({ error: "This Forge environment is not served here" });
    }
    req.forge = {
      cloudId: fit.context?.cloudId || null,
      apiBaseUrl: fit.app?.apiBaseUrl || null,
      principal: fit.principal || fit.sub || null,
      installationId: fit.app?.installationId || null,
      environment,
      systemToken: req.headers["x-forge-oauth-system"] || null,
      userToken: req.headers["x-forge-oauth-user"] || null,
    };
    if (process.env.DIAG_TOKEN_CLAIMS === "1") {
      // Diagnostics only: claim names and scopes of the forwarded tokens, never the tokens.
      const claims = (t) => {
        try {
          const p = JSON.parse(Buffer.from(String(t).split(".")[1], "base64url").toString());
          return { keys: Object.keys(p), scope: p.scope ?? p.scp ?? null, aud: p.aud ?? null };
        } catch {
          return t ? "opaque" : null;
        }
      };
      log({ event: "token-claims", fitKeys: Object.keys(fit), apiBaseUrl: req.forge.apiBaseUrl,
        system: claims(req.forge.systemToken), user: claims(req.forge.userToken) });
    }
    return next();
  };
}

const agentCard = {
  name: "Breach Clock",
  description: "Works out which privacy laws apply to a personal-data breach, when each notice is due, and drafts the notices for a person to review. Never sends anything.",
  supportedInterfaces: [{ protocolBinding: "JSONRPC", protocolVersion: "1.0", tenant: "", url: "https://example.invalid/a2a/json-rpc" }],
  provider: undefined,
  version: "1.0.0",
  capabilities: { extensions: [], streaming: true },
  securitySchemes: {},
  securityRequirements: [],
  defaultInputModes: ["text/plain"],
  defaultOutputModes: ["text/markdown"],
  skills: [],
  signatures: [],
};

/**
 * @param o.appId      Forge app id (uuid)
 * @param o.jwks       key set for FIT verification (remote JWKS by default)
 * @param o.log        structured logger: (record) => void
 * @param o.fetchImpl  fetch for Atlassian callbacks (tests inject a fake)
 */
export function createServer({ appId = process.env.FORGE_APP_ID, jwks, log = () => {}, fetchImpl = fetch,
  allowedEnvironments = (process.env.FORGE_ENVIRONMENTS || "").split(",").filter(Boolean), now } = {}) {
  const agent = createBreachAgent({ log, fetchImpl, now });
  const requestHandler = new DefaultRequestHandler(agentCard, new InMemoryTaskStore(), agent);
  const app = express();
  app.disable("x-powered-by");
  app.get("/healthz", (_req, res) => res.status(204).end());
  app.use("/a2a/json-rpc",
    forgeAuth({ appId, jwks: jwks || createRemoteJWKSet(new URL(FORGE_JWKS_URL)), log, allowedEnvironments }),
    express.json({ limit: "512kb" }),
    jsonRpcHandler({
      requestHandler,
      userBuilder: async (req) => ({ isAuthenticated: true, userName: req.forge.principal || "forge", forge: req.forge }),
    }));
  app.use((_req, res) => res.status(404).end());
  return { app, agent };
}
