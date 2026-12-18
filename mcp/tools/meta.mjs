import { z } from "zod";
import { bridgeFetch, uiCommand } from "../client.mjs";
import { tool } from "../util.mjs";

export function registerMetaTools(server) {
  server.registerTool(
    "health",
    {
      title: "Bridge health",
      description:
        "Check whether the Herald bridge is up, plus data paths, active scan, and whether the live UI context is fresh.",
      inputSchema: {},
    },
    tool(async () => {
      const [health, ui] = await Promise.all([
        bridgeFetch("/api/health"),
        bridgeFetch("/api/ui/context").catch((err) => ({
          error: err.message,
          context: null,
        })),
      ]);
      return {
        bridge: health,
        ui: ui.context
          ? {
              uiConnected: ui.context.uiConnected,
              ageMs: ui.context.ageMs,
              hash: ui.context.hash,
              route: ui.context.route,
              applyActive: Boolean(ui.context.apply?.active),
            }
          : ui,
      };
    }),
  );

  server.registerTool(
    "get_context",
    {
      title: "Current UI context",
      description:
        "Read the page the user is on (route/hash), whether Apply mode is open, focused field, drafts, and form field summaries. Requires the Herald UI to be open and syncing.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/ui/context")),
  );

  server.registerTool(
    "navigate",
    {
      title: "Navigate UI",
      description:
        "Change the Herald page. Same sections as the in-app assistant: home, pipeline (status), discover (sub), sources (kind/slug), preferences, cvs (part), profile (part), settings (part), apply (jobId). Requires the UI to be open.",
      inputSchema: {
        section: z
          .string()
          .describe(
            "Page section: home | pipeline | discover | sources | preferences | cvs | profile | settings | apply",
          ),
        status: z
          .enum(["inbox", "evaluate", "ready", "applied", "interview", "rejected", "accepted", "skip"])
          .optional()
          .describe("For section=pipeline"),
        sub: z
          .string()
          .optional()
          .describe("For discover: scans | schedules | activity | preferences | run (with runId in hash via sub)"),
        kind: z
          .enum(["companies", "pages", "boards"])
          .optional()
          .describe("For section=sources"),
        slug: z.string().optional().describe("Optional company/board slug under sources"),
        part: z
          .string()
          .optional()
          .describe(
            "profile: basics|contact|links|authorization|background|selfid|answers|memory; cvs: favourites|master|skills|studio; settings: general|appearance|storage|ai|tracking|help|data",
          ),
        jobId: z
          .union([z.string(), z.number()])
          .optional()
          .describe("Required when section=apply"),
      },
    },
    tool(async (args) => uiCommand("navigate", args)),
  );
}
