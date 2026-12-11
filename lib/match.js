// Route matching and hint rendering.
//
// A route is deliberately plain data so a user can hand-edit the JSON store:
//
//   {
//     id: "example",
//     patterns: ["some trigger", "另一个触发词"],
//     target: "example-skill",          // a skill name
//     targetKind: "skill",              // "skill" | "reference"
//     reference: "",                    // for targetKind === "reference": a path or URL
//     hint: "",                         // optional; rendered from target when empty
//     enabled: true,
//     priority: 100
//   }
//
// Matching is case-insensitive substring over the prompt, which is what a
// keyword map needs; anything cleverer makes the table impossible to reason
// about in the UI.

/** A route matches when any pattern appears in the prompt. */
export function matches(route, prompt) {
  if (!route || route.enabled === false) return false;
  const patterns = Array.isArray(route.patterns) ? route.patterns : [];
  if (patterns.length === 0) return false;
  const haystack = String(prompt ?? "").toLowerCase();
  if (haystack === "") return false;
  for (const pattern of patterns) {
    if (typeof pattern !== "string" || pattern === "") continue;
    if (haystack.includes(pattern.toLowerCase())) return true;
  }
  return false;
}

/** Highest-priority matching route, or undefined. Ties keep store order. */
export function pickRoute(routes, prompt) {
  let best;
  for (const route of routes ?? []) {
    if (!matches(route, prompt)) continue;
    if (best === undefined || (route.priority ?? 100) > (best.priority ?? 100)) best = route;
  }
  return best;
}

/**
 * The one line the model sees. Kept to a fixed shape on purpose: a hint that
 * reads like prose gets treated as conversation, a hint that reads like a
 * pointer gets acted on.
 */
export function renderHint(route, maxChars = 280) {
  const explicit = typeof route.hint === "string" ? route.hint.trim() : "";
  const target = String(route.target ?? "").trim();
  const reference = String(route.reference ?? "").trim();
  let body = explicit;
  if (body === "") {
    if (route.targetKind === "reference" && reference !== "") {
      body = `For this request, read ${reference} first and follow it.`;
    } else if (target !== "") {
      body = `For this request, use the \`${target}\` skill first.`;
    } else {
      return "";
    }
  }
  const line = `[skill-router] ${body}`;
  const limit = Number.isFinite(maxChars) && maxChars > 0 ? Math.floor(maxChars) : 280;
  return line.length > limit ? `${line.slice(0, Math.max(0, limit - 1))}…` : line;
}

/** Normalize one stored route; returns undefined when it cannot be used. */
export function normalizeRoute(raw, index) {
  if (raw == null || typeof raw !== "object") return undefined;
  const patterns = Array.isArray(raw.patterns)
    ? raw.patterns.filter((item) => typeof item === "string" && item.trim() !== "").map((item) => item.trim())
    : [];
  if (patterns.length === 0) return undefined;
  const target = typeof raw.target === "string" ? raw.target.trim() : "";
  const reference = typeof raw.reference === "string" ? raw.reference.trim() : "";
  const targetKind = raw.targetKind === "reference" ? "reference" : "skill";
  if (targetKind === "skill" && target === "") return undefined;
  if (targetKind === "reference" && reference === "") return undefined;
  return {
    id: typeof raw.id === "string" && raw.id !== "" ? raw.id : `route-${index + 1}`,
    patterns,
    target,
    targetKind,
    reference,
    hint: typeof raw.hint === "string" ? raw.hint : "",
    enabled: raw.enabled !== false,
    priority: Number.isFinite(raw.priority) ? Number(raw.priority) : 100,
  };
}
