// Route store and hit accounting.
//
// The store is a single JSON file the user can hand-edit; the panel writes it
// through the same normalizer, so a hand-edited file and a panel-edited file
// always end up in the same shape.

import { normalizeRoute } from "./match.js";
import { readJson, routesFile, statsFile, writeJsonAtomic } from "./paths.js";

const EMPTY_STORE = { version: 1, routes: [] };

export async function loadRoutes(ctx) {
  const raw = await readJson(routesFile(ctx), EMPTY_STORE);
  const list = Array.isArray(raw?.routes) ? raw.routes : Array.isArray(raw) ? raw : [];
  const routes = [];
  for (const [index, item] of list.entries()) {
    const route = normalizeRoute(item, index);
    if (route !== undefined) routes.push(route);
  }
  return { version: 1, routes };
}

export async function saveRoutes(ctx, store) {
  const routes = [];
  for (const [index, item] of (store?.routes ?? []).entries()) {
    const route = normalizeRoute(item, index);
    if (route !== undefined) routes.push(route);
  }
  const next = { version: 1, routes };
  await writeJsonAtomic(routesFile(ctx), next);
  return next;
}

/**
 * Hit counters. Deliberately tiny and unbounded-free: one record per route,
 * capped at the routes that exist, so the file cannot grow without a user edit.
 */
export async function loadStats(ctx) {
  const raw = await readJson(statsFile(ctx), { version: 1, routes: {} });
  return {
    version: 1,
    routes: raw?.routes != null && typeof raw.routes === "object" ? raw.routes : {},
  };
}

export async function recordHit(ctx, routeId, sessionId) {
  const stats = await loadStats(ctx);
  const entry = stats.routes[routeId] ?? { injected: 0, sessions: [], lastAt: 0 };
  entry.injected += 1;
  entry.lastAt = Date.now();
  if (typeof sessionId === "string" && sessionId !== "" && !entry.sessions.includes(sessionId)) {
    entry.sessions.push(sessionId);
    if (entry.sessions.length > 50) entry.sessions.splice(0, entry.sessions.length - 50);
  }
  stats.routes[routeId] = entry;
  await writeJsonAtomic(statsFile(ctx), stats);
  return entry;
}
