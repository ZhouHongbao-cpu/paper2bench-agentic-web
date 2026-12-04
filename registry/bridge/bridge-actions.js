// Public read-only actions shared by ReproRegistry with any Open Agentic Website caller
// through its action bridge. Exposes only public benchmark baselines, known fragility traps,
// and public page facts — never session-specific incident reports or private visitor data.
import { RegistryApp } from "../script.js";
import { trustedHtml } from "../runtime/trusted-types.js";

/**
 * Shares ReproRegistry's public empirical reproducibility database across origins.
 */
class RegistryBridgeActions {
  /**
   * Public read-only dataset already visible on ReproRegistry's public page; safe to share
   * with every Open Agentic Website on the web.
   */
  static EVERY_SITE = ["*"];

  static PAGE = new URL("../index.html", import.meta.url).href;

  static registerActions(actions) {
    actions.register(RegistryBridgeActions.getBaselinesAction());
  }

  static getBaselinesAction() {
    return {
      name: "get_registry_baselines",
      description: "Read public historical conference reproducibility rates, community verified baselines, known fragile hyperparameter blacklists, and ReproRegistry page facts with links. Changes nothing. Call before answering about any benchmark baseline or trap.",
      effect: "read",
      availability: "bridge",
      callerOrigins: RegistryBridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          paperId: {
            type: "string",
            enum: ["all", ...RegistryApp.paperIds()],
            description: "Optional benchmark architecture id, or \"all\" for the full registry.",
          },
        },
      },
      execute: RegistryBridgeActions.getBaselines,
    };
  }

  static async getBaselines(args = {}) {
    const paperId = args.paperId === undefined || args.paperId === null || args.paperId === ""
      ? "all"
      : String(args.paperId).trim();
    if (paperId !== "all" && !RegistryApp.paperIds().includes(paperId)) {
      return {
        ok: false,
        field: "paperId",
        reason: `Unknown paperId "${paperId}". Valid values: all, ${RegistryApp.paperIds().join(", ")}.`,
      };
    }
    const publicData = RegistryApp.publicBaselines({ paperId });
    let pageFacts = RegistryApp.factsIn(null);
    if (typeof DOMParser !== "undefined") {
      try {
        const page = await RegistryBridgeActions.readPage(RegistryBridgeActions.PAGE);
        pageFacts = RegistryApp.factsIn(page);
      } catch {
        // Fallback to static canonical metadata if page fetch fails in offline contexts.
      }
    }
    return {
      ok: true,
      summary: publicData.summary,
      baselines: publicData.baselines,
      fragilityTraps: publicData.fragilityTraps,
      pageFacts,
    };
  }

  static async readPage(url) {
    if (typeof DOMParser === "undefined") {
      throw new Error("Reading the site's page needs a browser.");
    }
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`The site's page answered ${response.status}.`);
    }
    const page = new DOMParser().parseFromString(trustedHtml(await response.text()), "text/html");
    const base = page.createElement("base");
    base.href = url;
    page.head.prepend(base);
    return page;
  }
}

export const registerActions = RegistryBridgeActions.registerActions;
