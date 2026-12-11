/**
 * dsh-skill-router — browser half.
 *
 * A settings card under Settings → Plugins that shows and edits the routing
 * table, plus the "what has no route yet" list built from the user's own
 * sessions.
 *
 * Everything user-visible is plain text from `locale/*.json`; no HTML strings
 * are assembled here, so nothing needs escaping.
 */

window.__ModuleLoader__.load({
  id: "dsh-skill-router",
  factory: (require) => {
    const exports = {};
    const React = require("react");
    const { jsx, jsxs } = require("react/jsx-runtime");

    const API = "/api/dsh-skill-router";
    const NS = "skill-router";

    // ── i18n ────────────────────────────────────────────────────────────────

    const ZH = {
      title: "技能路由",
      summary: "把「这类问题该用哪个技能」记下来，命中时自动提示。",
      intro:
        "技能目录只列出已注册的技能。以文件形式存在的能力、或被同名近义技能盖住的能力，选型时看不见，只能每次口头指定。这里把那种对应关系记下来：命中问题时追加一行提示，让模型先看对的那个。",
      "mode.label": "注入模式",
      "mode.pointer": "提示（命中时追加一行指针）",
      "mode.off": "关闭注入（只记录）",
      "mode.help":
        "提示会追加到当前这一轮，因此会增加少量 token；关闭后只保留统计，不改动对话。",
      "routes.title": "路由表",
      "routes.empty": "还没有路由。用下面的「未覆盖清单」里的一条开始添加。",
      "routes.col.patterns": "触发词",
      "routes.col.target": "指向",
      "routes.col.hits": "命中",
      "routes.col.enabled": "启用",
      "routes.add": "新增一条",
      "routes.save": "保存",
      "routes.saved": "已保存",
      "routes.remove": "删除",
      "routes.patternsHelp": "多个触发词用逗号分隔；命中任意一个即算匹配。",
      "uncovered.title": "未覆盖清单",
      "uncovered.help":
        "从本机会话日志里采集：这些提问没有命中任何一条路由。挑一条，填入触发词即可创建路由。",
      "uncovered.empty": "还没有采集到提问。",
      "uncovered.refresh": "重新采集",
      "uncovered.prompt": "提问",
      "uncovered.used": "用到的技能",
      "uncovered.create": "为此建路由",
      "uncovered.loading": "采集中…",
      "field.patterns": "触发词",
      "field.kind": "类型",
      "field.kind.skill": "技能名",
      "field.kind.reference": "参考文件",
      "field.target": "技能名",
      "field.reference": "文件路径（相对技能目录）",
      "field.priority": "优先级",
      "error.load": "加载失败",
      "error.save": "保存失败",
      "error.badTarget": "技能名或文件路径不能为空。",
    };

    const EN = {
      title: "Skill router",
      summary: "Remembers which skill a kind of question needs, and points at it.",
      intro:
        "The skill catalog lists registered skills only. A capability that lives as a file — or one shadowed by a shallower near-namesake — is invisible when the model picks, so it has to be named by hand every time. This table records that mapping: on a match, one pointer line is appended so the model looks at the right one first.",
      "mode.label": "Injection mode",
      "mode.pointer": "Pointer (append one line on a match)",
      "mode.off": "Off (record only)",
      "mode.help":
        "A pointer is appended to the current step, so it costs a few tokens. Off keeps the statistics and leaves the conversation untouched.",
      "routes.title": "Routes",
      "routes.empty": "No routes yet. Start from an entry in the uncovered list below.",
      "routes.col.patterns": "Triggers",
      "routes.col.target": "Points at",
      "routes.col.hits": "Hits",
      "routes.col.enabled": "On",
      "routes.add": "Add a route",
      "routes.save": "Save",
      "routes.saved": "Saved",
      "routes.remove": "Remove",
      "routes.patternsHelp": "Comma-separated; matching any one trigger is enough.",
      "uncovered.title": "Uncovered questions",
      "uncovered.help":
        "Collected from this machine's session logs: these questions matched no route. Pick one and fill in triggers to create a route.",
      "uncovered.empty": "No questions collected yet.",
      "uncovered.refresh": "Collect again",
      "uncovered.prompt": "Question",
      "uncovered.used": "Skills used",
      "uncovered.create": "Route this",
      "uncovered.loading": "Collecting…",
      "field.patterns": "Triggers",
      "field.kind": "Kind",
      "field.kind.skill": "Skill name",
      "field.kind.reference": "Reference file",
      "field.target": "Skill name",
      "field.reference": "File path (relative to the skills root)",
      "field.priority": "Priority",
      "error.load": "Failed to load",
      "error.save": "Failed to save",
      "error.badTarget": "A skill name or file path is required.",
    };

    function format(text, params) {
      if (params === undefined) return text;
      return String(text).replace(/\{(\w+)\}/g, (_match, key) =>
        params[key] === undefined ? "" : String(params[key]),
      );
    }

    let t = (key, params) => format(ZH[key] !== undefined ? ZH[key] : key, params);

    function installI18n(ctx) {
      ctx.inject(["locale"], (i18nCtx) => {
        const disposeZh = i18nCtx.locale.register(NS, "zh", ZH);
        const disposeEn = i18nCtx.locale.register(NS, "en", EN);
        t = i18nCtx.locale.bind(NS);
        return () => {
          disposeEn();
          disposeZh();
          t = (key, params) => format(ZH[key] !== undefined ? ZH[key] : key, params);
        };
      });
    }

    // ── Styles ──────────────────────────────────────────────────────────────

    const CSS = [
      ".sr_card{display:flex;flex-direction:column;gap:12px;font-size:13px;line-height:1.5}",
      ".sr_intro{color:var(--dsw-alias-label-secondary);margin:0}",
      ".sr_row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}",
      ".sr_field{display:flex;flex-direction:column;gap:4px;flex:1;min-width:140px}",
      ".sr_label{color:var(--dsw-alias-label-secondary);font-size:12px}",
      ".sr_input,.sr_select{font:inherit;color:inherit;background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-label-dimmed);border-radius:6px;padding:5px 8px;width:100%;box-sizing:border-box}",
      ".sr_input:focus-visible,.sr_select:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-1px}",
      ".sr_button{font:inherit;color:inherit;background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-label-dimmed);border-radius:6px;padding:5px 12px;cursor:pointer}",
      ".sr_button:hover{background:var(--dsw-alias-bg-layer-1)}",
      ".sr_buttonPrimary{border-color:var(--dsw-alias-state-business-primary)}",
      ".sr_button:disabled{opacity:.5;cursor:default}",
      ".sr_table{width:100%;border-collapse:collapse}",
      ".sr_table th{text-align:left;font-weight:500;color:var(--dsw-alias-label-secondary);font-size:12px;padding:4px 6px;border-bottom:.5px solid var(--dsw-alias-label-dimmed)}",
      ".sr_table td{padding:4px 6px;border-bottom:.5px solid var(--dsw-alias-bg-layer-2);vertical-align:middle}",
      ".sr_mono{font-family:var(--dsw-font-mono,monospace);font-size:12px}",
      ".sr_hint{color:var(--dsw-alias-label-secondary);font-size:12px;margin:0}",
      ".sr_error{color:var(--dsw-alias-state-error,#d33);margin:0}",
      ".sr_empty{color:var(--dsw-alias-label-secondary);padding:8px 0;margin:0}",
      ".sr_sectionTitle{font-weight:600;margin:4px 0 0}",
      ".sr_prompt{max-width:36em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    ].join("");

    let styleElement = null;
    let styleRefs = 0;

    function ensureStyle() {
      styleRefs += 1;
      if (styleElement !== null) return;
      styleElement = document.createElement("style");
      styleElement.textContent = CSS;
      document.head.appendChild(styleElement);
    }

    function releaseStyle() {
      styleRefs -= 1;
      if (styleRefs > 0 || styleElement === null) return;
      styleElement.remove();
      styleElement = null;
      styleRefs = 0;
    }

    // ── API ─────────────────────────────────────────────────────────────────

    async function getJson(action, params) {
      const query = new URLSearchParams({ action, ...(params ?? {}) });
      const response = await fetch(`${API}?${query.toString()}`, {
        headers: { Accept: "application/json" },
      });
      const body = await response.json();
      if (!response.ok || body?.ok !== true) throw new Error(body?.error ?? `HTTP ${response.status}`);
      return body;
    }

    async function postJson(action, payload) {
      const response = await fetch(`${API}?action=${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok || body?.ok !== true) throw new Error(body?.error ?? `HTTP ${response.status}`);
      return body;
    }

    // ── Components ──────────────────────────────────────────────────────────

    function RouteRow(props) {
      const { route, onChange, onRemove } = props;
      const set = (patch) => onChange({ ...route, ...patch });
      return jsxs("tr", {
        children: [
          jsx("td", {
            children: jsx("input", {
              className: "sr_input sr_mono",
              value: route.patterns.join(", "),
              onChange: (event) =>
                set({
                  patterns: event.target.value
                    .split(",")
                    .map((item) => item.trim())
                    .filter((item) => item !== ""),
                }),
            }),
          }),
          jsx("td", {
            children: jsxs("div", {
              className: "sr_row",
              children: [
                jsx("select", {
                  className: "sr_select",
                  value: route.targetKind,
                  onChange: (event) => set({ targetKind: event.target.value }),
                  children: [
                    jsx("option", { value: "skill", children: t("field.kind.skill") }),
                    jsx("option", { value: "reference", children: t("field.kind.reference") }),
                  ],
                }),
                jsx("input", {
                  className: "sr_input sr_mono",
                  value: route.targetKind === "skill" ? route.target : route.reference,
                  placeholder:
                    route.targetKind === "skill" ? t("field.target") : t("field.reference"),
                  onChange: (event) =>
                    set(
                      route.targetKind === "skill"
                        ? { target: event.target.value }
                        : { reference: event.target.value },
                    ),
                }),
              ],
            }),
          }),
          jsx("td", { className: "sr_mono", children: String(route.hits ?? 0) }),
          jsx("td", {
            children: jsx("input", {
              type: "checkbox",
              checked: route.enabled !== false,
              onChange: (event) => set({ enabled: event.target.checked }),
            }),
          }),
          jsx("td", {
            children: jsx("button", {
              type: "button",
              className: "sr_button",
              onClick: onRemove,
              children: t("routes.remove"),
            }),
          }),
        ],
      });
    }

    function UncoveredList(props) {
      const { sessions, onCreate, loading, onRefresh } = props;
      const rows = [];
      for (const session of sessions) {
        for (const turn of session.turns) rows.push({ session, turn });
      }
      return jsxs("div", {
        className: "sr_card",
        children: [
          jsxs("div", {
            className: "sr_row",
            children: [
              jsx("p", { className: "sr_sectionTitle", children: t("uncovered.title") }),
              jsx("button", {
                type: "button",
                className: "sr_button",
                onClick: onRefresh,
                disabled: loading === true,
                children: loading === true ? t("uncovered.loading") : t("uncovered.refresh"),
              }),
            ],
          }),
          jsx("p", { className: "sr_hint", children: t("uncovered.help") }),
          rows.length === 0
            ? jsx("p", { className: "sr_empty", children: t("uncovered.empty") })
            : jsx("table", {
                className: "sr_table",
                children: [
                  jsx("thead", {
                    children: jsx("tr", {
                      children: [
                        jsx("th", { children: t("uncovered.prompt") }),
                        jsx("th", { children: t("uncovered.used") }),
                        jsx("th", {}),
                      ],
                    }),
                  }),
                  jsx("tbody", {
                    children: rows.slice(0, 40).map((row, index) =>
                      jsxs(
                        "tr",
                        {
                          children: [
                            jsx("td", {
                              children: jsx("div", {
                                className: "sr_prompt",
                                title: row.turn.prompt,
                                children: row.turn.prompt,
                              }),
                            }),
                            jsx("td", {
                              className: "sr_mono",
                              children:
                                row.turn.targets.map((target) => target.name).join(", ") || "—",
                            }),
                            jsx("td", {
                              children: jsx("button", {
                                type: "button",
                                className: "sr_button",
                                onClick: () => onCreate(row.turn),
                                children: t("uncovered.create"),
                              }),
                            }),
                          ],
                        },
                        `${row.session.id}-${index}`,
                      ),
                    ),
                  }),
                ],
              }),
        ],
      });
    }

    function SkillRouterCard() {
      React.useEffect(() => {
        ensureStyle();
        return releaseStyle;
      }, []);

      const [routes, setRoutes] = React.useState([]);
      const [settings, setSettings] = React.useState({ mode: "pointer" });
      const [sessions, setSessions] = React.useState([]);
      const [loading, setLoading] = React.useState(true);
      const [collecting, setCollecting] = React.useState(false);
      const [error, setError] = React.useState("");
      const [saved, setSaved] = React.useState(false);

      const load = React.useCallback(async () => {
        try {
          const body = await getJson("overview");
          setRoutes(body.routes ?? []);
          setSettings(body.settings ?? { mode: "pointer" });
          setError("");
        } catch (cause) {
          setError(`${t("error.load")}: ${cause.message}`);
        } finally {
          setLoading(false);
        }
      }, []);

      React.useEffect(() => {
        void load();
      }, [load]);

      const collect = React.useCallback(async () => {
        setCollecting(true);
        try {
          const body = await getJson("signals", { limit: "200" });
          setSessions(body.sessions ?? []);
          setError("");
        } catch (cause) {
          setError(`${t("error.load")}: ${cause.message}`);
        } finally {
          setCollecting(false);
        }
      }, []);

      const save = React.useCallback(async () => {
        try {
          const body = await postJson("routes", { routes });
          setRoutes(body.routes ?? []);
          setSaved(true);
          setError("");
          window.setTimeout(() => setSaved(false), 1600);
        } catch (cause) {
          setError(`${t("error.save")}: ${cause.message}`);
        }
      }, [routes]);

      const changeMode = React.useCallback(async (mode) => {
        setSettings((current) => ({ ...current, mode }));
        try {
          await postJson("settings", { mode });
        } catch (cause) {
          setError(`${t("error.save")}: ${cause.message}`);
        }
      }, []);

      const updateRoute = React.useCallback((index, next) => {
        setRoutes((current) => current.map((route, at) => (at === index ? next : route)));
      }, []);

      const removeRoute = React.useCallback((index) => {
        setRoutes((current) => current.filter((_route, at) => at !== index));
      }, []);

      const addRoute = React.useCallback(() => {
        setRoutes((current) => [
          ...current,
          {
            id: `route-${Date.now().toString(36)}`,
            patterns: [],
            targetKind: "skill",
            target: "",
            reference: "",
            enabled: true,
            priority: 100,
            hits: 0,
          },
        ]);
      }, []);

      const createFromTurn = React.useCallback((turn) => {
        const used = turn.targets.find((target) => target.kind === "skill");
        const reference = turn.targets.find((target) => target.kind === "reference");
        setRoutes((current) => [
          ...current,
          {
            id: `route-${Date.now().toString(36)}`,
            patterns: [],
            targetKind: used === undefined && reference !== undefined ? "reference" : "skill",
            target: used?.name ?? "",
            reference: reference?.name ?? "",
            enabled: true,
            priority: 100,
            hits: 0,
          },
        ]);
      }, []);

      if (loading) {
        return jsx("div", { className: "sr_card", children: jsx("p", { className: "sr_empty", children: t("uncovered.loading") }) });
      }

      return jsxs("div", {
        className: "sr_card",
        children: [
          jsx("p", { className: "sr_intro", children: t("intro") }),
          jsxs("div", {
            className: "sr_row",
            children: [
              jsx("div", { className: "sr_field", children: [
                jsx("span", { className: "sr_label", children: t("mode.label") }),
                jsx("select", {
                  className: "sr_select",
                  value: settings.mode,
                  onChange: (event) => void changeMode(event.target.value),
                  children: [
                    jsx("option", { value: "pointer", children: t("mode.pointer") }),
                    jsx("option", { value: "off", children: t("mode.off") }),
                  ],
                }),
              ] }),
              jsx("p", { className: "sr_hint", children: t("mode.help") }),
            ],
          }),
          error === "" ? null : jsx("p", { className: "sr_error", children: error }),
          jsxs("div", {
            className: "sr_row",
            children: [
              jsx("p", { className: "sr_sectionTitle", children: t("routes.title") }),
              jsx("button", { type: "button", className: "sr_button", onClick: addRoute, children: t("routes.add") }),
              jsx("button", {
                type: "button",
                className: "sr_button sr_buttonPrimary",
                onClick: () => void save(),
                children: saved ? t("routes.saved") : t("routes.save"),
              }),
            ],
          }),
          jsx("p", { className: "sr_hint", children: t("routes.patternsHelp") }),
          routes.length === 0
            ? jsx("p", { className: "sr_empty", children: t("routes.empty") })
            : jsx("table", {
                className: "sr_table",
                children: [
                  jsx("thead", {
                    children: jsx("tr", {
                      children: [
                        jsx("th", { children: t("routes.col.patterns") }),
                        jsx("th", { children: t("routes.col.target") }),
                        jsx("th", { children: t("routes.col.hits") }),
                        jsx("th", { children: t("routes.col.enabled") }),
                        jsx("th", {}),
                      ],
                    }),
                  }),
                  jsx("tbody", {
                    children: routes.map((route, index) =>
                      jsx(
                        RouteRow,
                        {
                          route,
                          onChange: (next) => updateRoute(index, next),
                          onRemove: () => removeRoute(index),
                        },
                        route.id ?? String(index),
                      ),
                    ),
                  }),
                ],
              }),
          jsx(UncoveredList, {
            sessions,
            loading: collecting,
            onRefresh: () => void collect(),
            onCreate: createFromTurn,
          }),
        ],
      });
    }

    // ── Plugin entry ────────────────────────────────────────────────────────

    exports.inject = ["slots"];

    exports.apply = (ctx) => {
      installI18n(ctx);
      // Settings → <own entry in the left nav>: the same panel as a top-level
      // section, so it is reachable without drilling into the plugin's page.
      // `order` 25 puts it after agent-presets (20) and before market (40);
      // the label is a function so it re-resolves after the locale binds.
      ctx.slots.inject("settings.section", () =>
        ctx.slots.register(
          {
            name: "settings.section",
            id: "skill-router",
            order: 25,
            locale: NS,
            label: () => t("title"),
          },
          SkillRouterCard,
        ),
      );
      // Settings → Plugins: the card renders inline under this bundle's
      // description. The slot key is the bundle package name and is a shared
      // namespace — a second registrant throws, and a throwing client apply
      // takes the whole plugin down.
      const disposeRow = [];
      let bundleConfigLive = false;
      ctx.slots.inject("plugins.bundle.config", () => {
        bundleConfigLive = true;
        // One form, one entry: drop the fallback row as soon as the inline
        // slot exists, or the same table shows up twice.
        while (disposeRow.length > 0) {
          const dispose = disposeRow.pop();
          if (typeof dispose === "function") dispose();
        }
        return ctx.slots.register(
          { name: "plugins.bundle.config", key: "dsh-skill-router" },
          SkillRouterCard,
        );
      });
      // Older hosts have no inline slot; this is then the only entry.
      ctx.slots.inject("settings.plugin.item", () => {
        if (bundleConfigLive) return undefined;
        const dispose = ctx.slots.register(
          { name: "settings.plugin.item", key: "skill-router", order: 120 },
          SkillRouterCard,
        );
        disposeRow.push(dispose);
        return dispose;
      });
    };

    return exports;
  },
});
