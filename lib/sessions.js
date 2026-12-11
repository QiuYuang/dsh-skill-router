// Session-log collection.
//
// Session logs are multi-frame zstd: one frame per append. Decompressing the
// whole file at once fails with "Unknown frame descriptor", so the frame
// boundaries are walked from the header and each frame is decompressed on its
// own. Everything here is synchronous on purpose — the collector runs on
// demand, and a few hundred small files are faster than a promise per file.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { zstdDecompressSync } from "node:zlib";
import { sessionsRoot } from "./paths.js";

const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
const SESSION_LOG_FILENAME = "session.v4.jsonl.zstd";
/** Refuse to inflate a pathological log rather than exhaust memory. */
const MAX_INFLATED_BYTES = 64 * 1024 * 1024;

function hasMagic(buffer, offset) {
  return (
    buffer[offset] === ZSTD_MAGIC[0] &&
    buffer[offset + 1] === ZSTD_MAGIC[1] &&
    buffer[offset + 2] === ZSTD_MAGIC[2] &&
    buffer[offset + 3] === ZSTD_MAGIC[3]
  );
}

/** Split a concatenated zstd stream into frames by walking each frame header. */
export function splitZstdFrames(buffer) {
  const frames = [];
  let offset = 0;
  while (offset + 4 <= buffer.length) {
    if (!hasMagic(buffer, offset)) {
      // Not a frame header: hand the remainder to the decompressor rather than
      // silently dropping bytes.
      frames.push(buffer.subarray(offset));
      break;
    }
    const descriptor = buffer[offset + 4];
    if (descriptor === undefined) break;
    const singleSegment = (descriptor & 0x20) !== 0;
    const hasChecksum = (descriptor & 0x04) !== 0;
    const dictIdFlag = descriptor & 0x03;
    const fcsFlag = descriptor >>> 6;
    let cursor = offset + 5;
    if (!singleSegment) cursor += 1; // Window_Descriptor
    cursor += [0, 1, 2, 4][dictIdFlag];
    cursor += [singleSegment ? 1 : 0, 2, 4, 8][fcsFlag];
    if (cursor > buffer.length) break;
    let block = cursor;
    let end = -1;
    while (block + 3 <= buffer.length) {
      const header = buffer[block] | (buffer[block + 1] << 8) | (buffer[block + 2] << 16);
      const lastBlock = (header & 0x01) !== 0;
      const blockType = (header >>> 1) & 0x03;
      const blockSize = header >>> 3;
      block += 3 + (blockType === 1 ? 1 : blockSize);
      if (lastBlock) {
        if (hasChecksum) block += 4;
        end = block;
        break;
      }
    }
    if (end < 0 || end > buffer.length) break;
    frames.push(buffer.subarray(offset, end));
    offset = end;
  }
  if (frames.length === 0) frames.push(buffer);
  return frames;
}

/** Decode one session log into its JSON lines. */
export function readSessionEvents(file) {
  let buffer;
  try {
    buffer = readFileSync(file);
  } catch {
    return [];
  }
  let text = "";
  try {
    for (const frame of splitZstdFrames(buffer)) {
      const chunk = zstdDecompressSync(frame);
      text += chunk.toString("utf8");
      if (text.length > MAX_INFLATED_BYTES) return [];
    }
  } catch {
    // A log written by an older format, or a corrupt frame: skip this session.
    try {
      text = buffer.toString("utf8");
    } catch {
      return [];
    }
  }
  const events = [];
  for (const line of text.split("\n")) {
    if (line === "") continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      /* One corrupt line must not discard the session. */
    }
  }
  return events;
}

/** Every session log under the sessions root, newest first. */
export function listSessionLogs(root) {
  const logs = [];
  let workspaces;
  try {
    workspaces = readdirSync(root);
  } catch {
    return logs;
  }
  for (const workspace of workspaces) {
    const workspacePath = join(root, workspace);
    let stat;
    try {
      stat = statSync(workspacePath);
    } catch {
      continue;
    }
    if (!stat.isDirectory()) continue;
    let sessions;
    try {
      sessions = readdirSync(workspacePath);
    } catch {
      continue;
    }
    for (const session of sessions) {
      const file = join(workspacePath, session, SESSION_LOG_FILENAME);
      let fileStat;
      try {
        fileStat = statSync(file);
      } catch {
        continue;
      }
      if (!fileStat.isFile()) continue;
      logs.push({ workspace, session, file, mtime: fileStat.mtimeMs, size: fileStat.size });
    }
  }
  logs.sort((a, b) => b.mtime - a.mtime);
  return logs;
}

/**
 * Reduce one session's events to the signals this plugin learns from:
 * the user's real questions, and what the agent actually used to answer them.
 *
 * Only `source.kind === "user"` counts as a question — the runtime context,
 * skill catalog, time context and other plugin injections all arrive as
 * `user/message` too, and counting them would poison every statistic.
 */
export function extractSignals(events) {
  const turns = [];
  let current = null;
  const pendingSkillCalls = new Map();

  for (const event of events ?? []) {
    if (event?.type === "user/message") {
      const source = event.data?.source ?? {};
      if (source.kind !== "user") continue;
      const text = (event.data?.content ?? [])
        .filter((block) => block?.type === "text" && typeof block.text === "string")
        .map((block) => block.text)
        .join("\n")
        .trim();
      if (text === "") continue;
      current = { prompt: text, turn: event.data?.turn ?? null, targets: [], at: event.time ?? 0 };
      turns.push(current);
      continue;
    }
    if (event?.type === "tool/call") {
      const name = event.data?.name;
      if (current === null) continue;
      if (name === "skill") {
        const skill = readSkillArgument(event.data?.arguments);
        if (skill !== "") {
          current.targets.push({ kind: "skill", name: skill });
          pendingSkillCalls.set(event.data?.callId, skill);
        }
        continue;
      }
      // Any tool call whose arguments name a reference file counts as using
      // that reference. This is what catches capabilities that are read as
      // files rather than invoked as skills.
      const reference = readReferenceArgument(event.data?.arguments);
      if (reference !== "") current.targets.push({ kind: "reference", name: reference });
    }
  }
  return turns;
}

function readSkillArgument(raw) {
  if (typeof raw !== "string" || raw === "") return "";
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed?.name === "string" ? parsed.name.trim() : "";
  } catch {
    return "";
  }
}

const REFERENCE_PATTERN = /(?:^|[\\/])([A-Za-z0-9._-]+)[\\/](SKILL|AGENTS)\.md$/;

function readReferenceArgument(raw) {
  if (typeof raw !== "string" || raw === "") return "";
  let text = raw;
  try {
    text = JSON.stringify(JSON.parse(raw));
  } catch {
    /* Not JSON: scan the raw string. */
  }
  const match = REFERENCE_PATTERN.exec(text);
  return match === null ? "" : `${match[1]}/${match[2]}.md`;
}

/** All signals across every session log under the root. */
export function collectSignals(root, limit = 0) {
  const logs = listSessionLogs(root);
  const selected = limit > 0 ? logs.slice(0, limit) : logs;
  const sessions = [];
  for (const log of selected) {
    const turns = extractSignals(readSessionEvents(log.file));
    if (turns.length === 0) continue;
    sessions.push({ id: log.session, workspace: log.workspace, mtime: log.mtime, turns });
  }
  return sessions;
}
