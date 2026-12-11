// dsh-skill-router — Host half.
//
// The model picks skills from a catalog that lists only registered skills. A
// capability that lives as a reference file, or a skill that is registered but
// has a shallower near-namesake, is therefore invisible at selection time, and
// the user ends up naming the right one by hand on every turn.
//
// This plugin learns that routing from the user's own sessions, exposes it as
// an editable table, and — when a route matches — appends one short pointer to
// the step's messages.
//
// Why it appends instead of rewriting the catalog: measured on a real profile,
// `agent/pre-step` receives only this step's incremental messages, not the
// catalog message, so a plugin cannot narrow the catalog. Appending is the one
// mechanism the host actually supports for per-step material.

import { pickRoute, renderHint } from "./match.js";
import { dataDir, sessionsRoot } from "./paths.js";
import { collectSignals } from "./sessions.js";
import { loadRoutes, loadStats, recordHit, saveRoutes } from "./store.js";

export const name = "dsh-skill-router";

export async function apply(ctx, config) {
  const settings = normalizeConfig(config);
  const injected = new Map(); // `${sessionId}\u0000${routeId}` -> count

  // ── Per-step routing hint ────────────────────────────────────────────────
  ctx.on(
    "agent/pre-step",
    async ({ agent, signal }, next) => {
      const decision = await next();
      if (decision?.kind !== "enter") return decision;
      if (signal?.aborted) return decision;
      if (!settings.enabled || settings.mode === "off") return decision;

      const sessionId = sessionIdOf(agent);
      const prompt = lastUserPrompt(agent);
      if (prompt === "") return decision;

      const store = await loadRoutes(ctx);
      const route = pickRoute(store.routes, prompt);
      if (route === undefined) return decision;

      const key = `${sessionId}\u0000${route.id}`;
      const used = injected.get(key) ?? 0;
      if (used >= settings.maxInjectionsPerRoutePerSession) return decision;

      const text = renderHint(route, settings.maxHintChars);
      if (text === "") return decision;

      injected.set(key, used + 1);
      void recordHit(ctx, route.id, sessionId).catch(() => undefined);

      return {
        kind: "enter",
        messages: [...decision.messages, hintMessage(text)],
      };
    },
    { prepend: true },
  );

  // ── HTTP surface for the panel ───────────────────────────────────────────
  ctx.inject(["webServer"], (httpCtx) => {
    let dispose = null;
    try {
      dispose = httpCtx.webServer.register({
        kind: "exact",
        path: "/api/dsh-skill-router",
        handler: (req, res) => handleRequest(ctx, settings, req, res),
      });
    } catch (error) {
      log("failed to register /api/dsh-skill-router", error);
    }
    return () => {
      try {
        dispose?.();
      } catch {
        /* Releasing on unload must not throw. */
      }
    };
  });
}

// ── Request handling ───────────────────────────────────────────────────────

async function handleRequest(ctx, settings, req, res) {
  let url = null;
  try {
    url = new URL(req.url ?? "/", "http://localhost");
  } catch {
    url = null;
  }
  const action = url?.searchParams.get("action") ?? "overview";

  try {
    if (req.method === "GET" && action === "overview") {
      writeJson(res, 200, await buildOverview(ctx, settings));
      return;
    }
    if (req.method === "GET" && action === "signals") {
      const limit = clampInt(url?.searchParams.get("limit"), 50, 1, 500);
      writeJson(res, 200, { ok: true, sessions: collectSignals(sessionsRoot(ctx), limit) });
      return;
    }
    if (req.method === "POST" && action === "routes") {
      if (!isSameOriginJsonRequest(req)) {
        writeJson(res, 403, { ok: false, error: "forbidden" });
        return;
      }
      const body = JSON.parse((await readRequestBody(req)).trim() || "{}");
      const saved = await saveRoutes(ctx, { routes: body?.routes ?? [] });
      writeJson(res, 200, { ok: true, ...saved });
      return;
    }
    if (req.method === "POST" && action === "settings") {
      if (!isSameOriginJsonRequest(req)) {
        writeJson(res, 403, { ok: false, error: "forbidden" });
        return;
      }
      const body = JSON.parse((await readRequestBody(req)).trim() || "{}");
      if (typeof body?.mode === "string" && ["off", "pointer"].includes(body.mode)) settings.mode = body.mode;
      writeJson(res, 200, { ok: true, settings: publicSettings(settings) });
      return;
    }
    writeJson(res, 404, { ok: false, error: "unknown action" });
  } catch (error) {
    writeJson(res, 400, { ok: false, error: error instanceof Error ? error.message : String(error) });
  }
}

async function buildOverview(ctx, settings) {
  const [store, stats] = await Promise.all([loadRoutes(ctx), loadStats(ctx)]);
  return {
    ok: true,
    version: 1,
    settings: publicSettings(settings),
    dataDir: dataDir(ctx),
    routes: store.routes.map((route) => ({
      ...route,
      hits: stats.routes[route.id]?.injected ?? 0,
      lastAt: stats.routes[route.id]?.lastAt ?? 0,
    })),
  };
}

// ── Session helpers ────────────────────────────────────────────────────────

function sessionIdOf(agent) {
  return agent?.session?.header?.id ?? agent?.session?.id ?? "";
}

/**
 * The current step's user prompt.
 *
 * `decision.messages` carries only incremental material, so the prompt is read
 * back from the session log: walk backwards for the newest user message whose
 * source is the user rather than a system injection.
 */
function lastUserPrompt(agent) {
  const session = agent?.session;
  if (session === undefined) return "";
  let seq;
  try {
    seq = Number(session.seq ?? 0);
  } catch {
    return "";
  }
  for (let index = seq - 1; index >= 0; index -= 1) {
    let event;
    try {
      event = session.eventAt?.(index);
    } catch {
      return "";
    }
    if (event?.type !== "user/message") continue;
    const source = event.data?.source ?? {};
    if (source.kind !== "user") continue;
    const text = (event.data?.content ?? [])
      .filter((block) => block?.type === "text" && typeof block.text === "string")
      .map((block) => block.text)
      .join("\n")
      .trim();
    if (text !== "") return text;
  }
  return "";
}

/** The message appended to this step. Shape matches the host's own injections. */
function hintMessage(text) {
  return {
    id: `skill-router-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    role: "user",
    content: [{ type: "text", text }],
    source: { kind: "plugin:skill-router", form: "recall" },
  };
}

// ── Configuration ──────────────────────────────────────────────────────────

function normalizeConfig(raw) {
  const src = raw != null && typeof raw === "object" ? raw : {};
  return {
    enabled: src.enabled !== false,
    mode: src.mode === "off" ? "off" : "pointer",
    maxHintChars: clampInt(src.maxHintChars, 280, 40, 2000),
    maxInjectionsPerRoutePerSession: clampInt(src.maxInjectionsPerRoutePerSession, 2, 1, 20),
  };
}

function publicSettings(settings) {
  return {
    enabled: settings.enabled,
    mode: settings.mode,
    maxHintChars: settings.maxHintChars,
    maxInjectionsPerRoutePerSession: settings.maxInjectionsPerRoutePerSession,
  };
}

function clampInt(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

// ── HTTP helpers ───────────────────────────────────────────────────────────

function writeJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

function readRequestBody(req, limit = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/**
 * Writes need proof that the request came from this page.
 *
 * A cross-site form cannot send `application/json`, so the content-type check
 * already blocks the classic CSRF shape; the origin check adds the case where a
 * caller bothers to set the header. Requests with neither `Origin` nor
 * `Sec-Fetch-Site` are refused unless they carry the host's session cookie —
 * that is the one proof a browser page cannot forge, and it is what the desktop
 * shell sends when it forwards `dsh-app://` requests (it strips the other two).
 */
function isSameOriginJsonRequest(req) {
  const headers = req?.headers ?? {};
  if (!String(headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) return false;
  if (headers["sec-fetch-site"] === "same-origin") return true;
  const origin = headers.origin;
  if (origin !== undefined && origin !== "") {
    // An Origin that is present decides on its own; never fall through to the
    // cookie, or a malformed Origin becomes the way around the comparison.
    if (typeof origin !== "string") return false;
    try {
      return new URL(origin).host === String(headers.host ?? "");
    } catch {
      return false;
    }
  }
  const cookie = headers.cookie;
  return typeof cookie === "string" && cookie.trim() !== "";
}

function log(message, error) {
  const detail = error instanceof Error ? error.message : error === undefined ? "" : String(error);
  console.warn(`[skill-router] ${message}${detail === "" ? "" : `: ${detail}`}`);
}

export { lastUserPrompt, hintMessage, normalizeConfig };
