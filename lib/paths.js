// Cross-platform location and small file helpers.
//
// Everything lives under one plugin-owned directory inside DSH_HOME, so no
// code here knows about any particular host layout beyond that one root.
// Windows and POSIX both go through `node:path`, never string concatenation.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { homedir } from "node:os";

/** Resolve DSH_HOME the same way the host does, with a portable fallback. */
export function dshHome(ctx) {
  let home = "";
  try {
    const service = typeof ctx?.get === "function" ? ctx.get("dshHomePath") : null;
    if (typeof service === "string") home = service;
    else if (service && typeof service.path === "string") home = service.path;
    else if (service && typeof service.value === "string") home = service.value;
  } catch {
    /* Service absent: fall through to the environment. */
  }
  if (home === "") home = String(process.env.DSH_HOME ?? "");
  if (home === "") home = join(homedir(), ".dsh");
  return home;
}

/** This plugin's own storage directory. */
export function dataDir(ctx) {
  return join(dshHome(ctx), "skill-router");
}

export function routesFile(ctx) {
  return join(dataDir(ctx), "routes.json");
}

export function statsFile(ctx) {
  return join(dataDir(ctx), "stats.json");
}

export function sessionsRoot(ctx) {
  return join(dshHome(ctx), "sessions");
}

/** Read JSON, or `fallback` when the file is missing or unreadable. */
export async function readJson(file, fallback) {
  try {
    const text = await readFile(file, "utf8");
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

/** Write JSON atomically: a crash mid-write must not leave a truncated store. */
export async function writeJsonAtomic(file, value) {
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`;
  await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(temp, file);
}
