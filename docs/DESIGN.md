# Design notes

## Why a plugin, and why this shape

The skill catalog the model picks from is built by the host from registered
skill providers. Measured on a real profile, a single catalog message is about
6.3 KB (median), and it lists only registered skills — a capability that lives
as a reference file, or one shadowed by a shallower near-namesake, never appears
there. The user's workaround is to name the right skill in the prompt, which
works but has to be repeated on every turn.

The obvious design — narrow the catalog per step so only plausible skills are
listed — turns out not to be reachable from a plugin. Two findings:

1. `SkillRegistry.collect()` caches on `{cwd, scopes, revision}`, and `revision`
   only changes when a provider is added or removed. Returning different content
   from a provider does not invalidate the cache.
2. More decisively: `agent/pre-step` receives only the incremental messages of
   the current step. On a real session it carried 0–1 messages (a time context),
   never the catalog. There is no catalog message to rewrite.

So the plugin appends instead. On a match it returns the step's messages plus
one short user-role message naming the skill to use or the reference file to
read. This is the same mechanism the host itself uses for other plugin
injections.

## What is learned, and from what

Session logs are multi-frame zstd: one frame per append, so decompressing the
whole file fails with `Unknown frame descriptor`. `splitZstdFrames()` walks each
frame header and decompresses frame by frame.

From each session the collector keeps:

- **questions** — `user/message` events whose `source.kind` is `user`. This
  filter matters: the runtime context, skill catalog, time context and other
  plugin injections all arrive as `user/message` too, and counting them would
  make every statistic meaningless.
- **what answered them** — `tool/call` events under that turn. A `skill` call
  records the skill name; any other call whose arguments mention a
  `…/SKILL.md` path records that reference.

That pairing is what fills the "uncovered questions" list: questions with no
route, shown next to what was actually used, so a route can be created from real
usage rather than guessed.

## Data model

`routes.json`:

```json
{
  "version": 1,
  "routes": [
    {
      "id": "route-abc",
      "patterns": ["trigger"],
      "targetKind": "skill",
      "target": "example-skill",
      "reference": "",
      "enabled": true,
      "priority": 100
    }
  ]
}
```

`stats.json` keeps one record per route: `{ injected, lastAt, sessions[] }`, with
the session list capped at 50 so the file cannot grow without a user edit.

Both files are written atomically (temp file + rename) and both are read through
the same normalizer the panel uses, so a hand-edited file and a panel-edited file
end up identical in shape.

## Boundaries

- No conversation-history writes: the pointer lives in the current step.
- No changes to other plugins' skills or descriptions.
- No custom session events: the host only accepts unknown event types that carry
  `ignorable: true`, and `Session.append()` does not set it.
- Same-origin JSON only for the write endpoints.

## Compatibility

All paths go through `node:path`; no shell-outs, no platform-specific commands.
zstd decompression uses `node:zlib`, so Node 22.15+ is required. The client half
is a single browser bundle with no build step, which is also what keeps it
portable across host versions.
