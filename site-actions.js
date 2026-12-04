// Registers Paper2Bench's 7 local operations with the Open Agentic Web browser runtime.
// Loaded by agent-manifest.json via "actions.module".
// Imports ./script.js by the exact URL index.html uses (no ?v= query) to share App.page.
import { App } from "./script.js";

/**
 * Wraps App.page operations as Open Agentic Web website_* tools.
 * Every write tool states "only when the visitor asks"; irreversible certificate issuance
 * requires visitor confirmation through site.js before execute runs.
 */
class Paper2BenchSiteActions {
  static registerActions(actions) {
    actions.register(Paper2BenchSiteActions.getWorkbenchStateAction());
    actions.register(Paper2BenchSiteActions.searchPaperSectionsAction());
    actions.register(Paper2BenchSiteActions.selectPaperAction());
    actions.register(Paper2BenchSiteActions.highlightSectionAction());
    actions.register(Paper2BenchSiteActions.setHyperparametersAction());
    actions.register(Paper2BenchSiteActions.runBenchmarkAction());
    actions.register(Paper2BenchSiteActions.publishAuditCertificateAction());
  }

  static getWorkbenchStateAction() {
    return {
      name: "get_workbench_state",
      description: "Read papers catalog, active paper sections/formulas/critic radar, current hyperparameters, version, latest run, signed certificates, and page facts with peer links. Changes nothing. Call before answering and again in any turn that needs version.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => App.page.getState(),
    };
  }

  static searchPaperSectionsAction() {
    return {
      name: "search_paper_sections",
      description: "Search paper sections and Unicode math formulas using local N-gram TF-IDF cosine similarity. Read-only; changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          paperId: {
            type: "string",
            description: "Paper id from website_get_workbench_state, or \"all\". Defaults to active paper.",
          },
          query: {
            type: "string",
            minLength: 1,
            maxLength: 160,
            description: "Keywords or formula terms to search for.",
          },
          topK: {
            type: "integer",
            minimum: 1,
            maximum: 10,
            description: "Max matching sections to return (default 3).",
          },
        },
      },
      execute: (args) => App.page.searchSections(args),
    };
  }

  static selectPaperAction() {
    return {
      name: "select_paper",
      description: "Call it only when the visitor asks to switch papers. Switches the active workbench paper, resets its baseline hyperparameters, clears latestRun, and returns the new version.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["paperId"],
        properties: {
          paperId: {
            type: "string",
            enum: App.page.catalogIds(),
            description: "Paper id from website_get_workbench_state.",
          },
        },
      },
      execute: (args) => App.page.selectPaper(args),
    };
  }

  static highlightSectionAction() {
    return {
      name: "highlight_section",
      description: "Call it only when the visitor asks to trace or highlight a section. Highlights a section card and its linked SVG architecture nodes on the active paper.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["sectionId"],
        properties: {
          sectionId: {
            type: "string",
            minLength: 1,
            maxLength: 40,
            description: "Section id (e.g. sec_1..sec_5) from website_get_workbench_state.",
          },
          riskTone: {
            type: "boolean",
            description: "True to use red-team risk highlight styling.",
          },
        },
      },
      execute: (args) => App.page.highlightSection(args),
    };
  }

  static setHyperparametersAction() {
    return {
      name: "set_hyperparameters",
      description: "Call it only when the visitor asks to change hyperparameters. Validates all values before mutating state, clears latestRun, and returns new version or ok false with reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["params"],
        properties: {
          paperId: {
            type: "string",
            enum: App.page.catalogIds(),
            description: "Optional target paper id; defaults to active paper.",
          },
          params: {
            type: "object",
            additionalProperties: false,
            description: "Hyperparameter overrides matching the target paper's paramsSpec.",
            properties: {
              aux_loss_weight: { type: "number", description: "MoE aux loss alpha (0..0.5)." },
              capacity_factor: { type: "number", description: "MoE capacity factor C (0.5..2.5)." },
              num_experts: { type: "integer", description: "MoE experts E (4..16)." },
              router_noise_std: { type: "number", description: "MoE noise std (0..0.5)." },
              num_kv_heads: { type: "integer", description: "GQA KV heads (1..8)." },
              enable_causal_mask: { type: "boolean", description: "GQA causal mask toggle." },
              seq_len: { type: "integer", description: "GQA sequence length (16..128)." },
              block_size: { type: "integer", description: "GQA flash tile size (8..32)." },
              rank_r: { type: "integer", description: "LoRA rank r (1..24)." },
              lora_alpha: { type: "number", description: "LoRA scaling alpha (0..64)." },
              lr_ratio_b_to_a: { type: "number", description: "LoRA+ eta_B/eta_A ratio (0.25..8)." },
              init_scale: { type: "number", description: "LoRA init scale (0.005..0.1)." },
            },
          },
        },
      },
      execute: (args) => App.page.setHyperparameters(args),
    };
  }

  static runBenchmarkAction() {
    return {
      name: "run_benchmark",
      description: "Call it only when the visitor asks to run or re-verify the simulation. Executes deterministic Float64 simulation, updates charts and 5 assertions, and returns metrics and new version.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          paperId: {
            type: "string",
            enum: App.page.catalogIds(),
            description: "Optional paper id to benchmark; defaults to active paper.",
          },
        },
      },
      execute: (args) => App.page.runBenchmark(args || {}),
    };
  }

  static publishAuditCertificateAction() {
    return {
      name: "publish_audit_certificate",
      description: "Sign and record an immutable SHA-256 audit certificate for latestRun. Ask for reviewerName (and optional note) first. In the turn you call it, first call website_get_workbench_state and wait for its result (or use the version from website_run_benchmark in this turn): earlier turn results are not kept. The browser asks the visitor to confirm; stale expectedVersion or missing run is refused.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["reviewerName", "expectedVersion"],
        properties: {
          reviewerName: {
            type: "string",
            minLength: 1,
            maxLength: 80,
            description: "Reviewer name given by the visitor.",
          },
          note: {
            type: "string",
            maxLength: 240,
            description: "Optional audit note given by the visitor.",
          },
          expectedVersion: {
            type: "integer",
            minimum: 1,
            description: "Latest state version from website_get_workbench_state or website_run_benchmark in this turn.",
          },
        },
      },
      execute: (args) => App.page.publishAuditCertificate(args),
    };
  }
}

export const registerActions = Paper2BenchSiteActions.registerActions;
