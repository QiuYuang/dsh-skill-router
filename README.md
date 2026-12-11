# dsh-skill-router

A DSH plugin that learns which skill a kind of question should route to, lets
you review and edit that mapping, and reminds the model of the right one while
you talk to it.

## The problem it solves

The skill catalog the model sees lists **registered skills only**. Two common
kinds of capability are therefore invisible at selection time:

- a capability that exists as a reference file and is only reached by reading
  it from an entry skill's body;
- a specific skill that is shadowed by a shallower near-namesake, so the model
  keeps picking the generic one.

In both cases the workaround is the same and it is manual: name the right skill
in the prompt, every single time. This plugin records that mapping once and
re-applies it.

## What it does

1. **Collects** the questions you actually asked, from this machine's own
   session logs, together with what the agent used to answer them.
2. **Shows** the mapping as an editable table in Settings → Plugins, plus a list
   of questions that no route covers yet.
3. **Reminds** the model on a match: one pointer line is appended to the step,
   naming the skill to use or the reference file to read first.

## What it deliberately does not do

- It does not rewrite the skill catalog. Measured against a real profile, the
  host hands `agent/pre-step` only this step's incremental messages — not the
  catalog message — so narrowing the catalog is not something a plugin can do.
  Appending one pointer is the mechanism the host actually supports.
- It does not change anyone else's skill descriptions.
- It does not write into the conversation history; the pointer lives in the
  current step only.

## Cost

In `pointer` mode a match adds one short line (about 40–80 characters, capped by
`maxHintChars`). A fresh install injects nothing at all: the table starts empty,
so there is nothing to match.

Set the mode to `off` to keep collecting statistics without touching the
conversation.

## Install

```sh
dsh plugin install dsh-skill-router
```

or through the GUI: Settings → Plugins → search for the package. The plugin
registers a bundle patch, so DSH must be restarted after install or upgrade.

## Configuration

The bundle config lives in `cordis.patch.yml` and can also be edited from the
panel:

| key | default | meaning |
| --- | --- | --- |
| `enabled` | `true` | master switch |
| `mode` | `pointer` | `pointer` appends a hint; `off` records only |
| `maxHintChars` | `280` | truncation length for the appended hint |
| `maxInjectionsPerRoutePerSession` | `2` | how many times one route may fire in one session |

## Data and privacy

Everything stays on this machine, under the DSH home directory:

- `<dsh home>/skill-router/routes.json` — the mapping, hand-editable.
- `<dsh home>/skill-router/stats.json` — hit counters.
- Session logs are only **read**, never modified.

Nothing is uploaded anywhere. The panel talks to a same-origin endpoint on the
DSH web server; cross-origin writes are rejected.

The plugin ships no data of its own: no default routes, no vendor names, no
paths. A fresh install knows nothing until it reads your own sessions.

## Platform support

Linux, macOS and Windows. All path handling goes through `node:path`; the
session-log reader walks zstd frames with `node:zlib`, so Node 22.15 or newer is
required.

## Reference file targets

A route can point at a skill by name, or at a reference file:

```json
{
  "id": "route-example",
  "patterns": ["some trigger", "另一个触发词"],
  "targetKind": "reference",
  "target": "",
  "reference": "skills/example/SKILL.md",
  "enabled": true,
  "priority": 100
}
```

The `reference` is the path as it appears in a tool call, which is what the
collector records.

## Licence

MIT.
