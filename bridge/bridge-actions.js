// Public read-only actions shared by Paper2Bench with any Open Agentic Website caller
// through its action bridge. Reuses App's static pure-data helpers without touching page
// state — never exposes visitor-uploaded custom papers, session certificates, or private data.
import { App } from "../script.js";
import { PAPERS_DATA } from "../papers_data.js";
import { trustedHtml } from "../runtime/trusted-types.js";

/**
 * Shares Paper2Bench's public canonical paper catalog, Unicode formulas, public page facts,
 * and local TF-IDF section search across origins.
 */
class Paper2BenchBridgeActions {
  static EVERY_SITE = ["*"];

  static PAGE = new URL("../index.html", import.meta.url).href;

  static registerActions(actions) {
    actions.register(Paper2BenchBridgeActions.getWorkbenchStateAction());
    actions.register(Paper2BenchBridgeActions.searchPaperSectionsAction());
  }

  static getWorkbenchStateAction() {
    return {
      name: "get_workbench_state",
      description: "Read Paper2Bench's public canonical paper catalog (Flash-MoE, GQA+RoPE, LoRA), Unicode formulas, hyperparameter specs, red-team radar summaries, and public page facts with peer links. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: Paper2BenchBridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: Paper2BenchBridgeActions.getWorkbenchState,
    };
  }

  static searchPaperSectionsAction() {
    return {
      name: "search_paper_sections",
      description: "Search canonical Paper2Bench sections and Unicode math formulas using TF-IDF cosine similarity. Read-only; changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: Paper2BenchBridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          paperId: {
            type: "string",
            enum: ["all", ...PAPERS_DATA.map((p) => p.id)],
            description: "Optional canonical paper id, or \"all\" to search every canonical paper.",
          },
          query: {
            type: "string",
            minLength: 1,
            maxLength: 160,
            description: "Search query text (e.g., routing collapse, causal mask, effective rank).",
          },
          topK: {
            type: "integer",
            minimum: 1,
            maximum: 10,
            description: "Maximum number of matching sections to return (default 3).",
          },
        },
      },
      execute: Paper2BenchBridgeActions.searchPaperSections,
    };
  }

  static async getWorkbenchState() {
    let pageFacts = {
      peerRegistry: {
        text: "Peer: ReproRegistry",
        links: [{ text: "Peer: ReproRegistry", href: "https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/registry/" }],
      },
    };
    if (typeof DOMParser !== "undefined") {
      try {
        const page = await Paper2BenchBridgeActions.readPage(Paper2BenchBridgeActions.PAGE);
        pageFacts = App.factsIn(page);
      } catch {
        // Keep canonical metadata fallback if offline.
      }
    }
    const papersCatalog = App.publicCatalog().map((entry) => {
      const full = PAPERS_DATA.find((p) => p.id === entry.id);
      return {
        ...entry,
        sections: (full?.sections || []).map((s) => ({
          section_id: s.section_id,
          title: s.title,
          takeaway: s.takeaway,
          formulas: s.formulas,
        })),
      };
    });
    return {
      ok: true,
      papersCatalog,
      pageFacts,
    };
  }

  static searchPaperSections(args = {}) {
    return App.searchCatalog(args.paperId || "all", args.query, args.topK ?? 3);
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

export const registerActions = Paper2BenchBridgeActions.registerActions;
