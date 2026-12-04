// Registers ReproRegistry's local operations with the Open Agentic Web browser runtime.
// Loaded by agent-manifest.json via "actions.module".
import { RegistryApp } from "./script.js";

/**
 * Exposes ReproRegistry's read, filter, and irreversible incident-logging operations.
 */
class RegistryActions {
  static registerActions(actions) {
    actions.register(RegistryActions.getBaselinesAction());
    actions.register(RegistryActions.filterRegistryAction());
    actions.register(RegistryActions.submitReportAction());
  }

  static getBaselinesAction() {
    return {
      name: "get_registry_baselines",
      description: "Read historical reproducibility rates, community verified baselines, blacklisted fragile hyperparameters, page facts with links, state version, and logged session reports. Changes nothing. Call before answering about any baseline or trap, and again in each turn that needs current version.",
      effect: "read",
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
      execute: RegistryActions.getBaselines,
    };
  }

  static getBaselines(args) {
    return RegistryApp.page.getBaselines(args || {});
  }

  static filterRegistryAction() {
    return {
      name: "filter_registry",
      description: "Call it only when the visitor asks to filter or search the visible registry tables. Updates architecture, severity, or keyword filter on the page. Returns the new state version and match counts, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          paperId: {
            type: "string",
            enum: ["all", ...RegistryApp.paperIds()],
            description: "Architecture id to filter by, or \"all\".",
          },
          severity: {
            type: "string",
            enum: ["all", "critical", "high", "moderate"],
            description: "Fragility trap severity level, or \"all\".",
          },
          query: {
            type: "string",
            maxLength: 100,
            description: "Keyword filter text; pass empty string to clear.",
          },
        },
      },
      execute: RegistryActions.filterRegistry,
    };
  }

  static filterRegistry(args) {
    return RegistryApp.page.filterRegistry(args || {});
  }

  static submitReportAction() {
    return {
      name: "submit_fragility_report",
      description: "Log an immutable SHA-256 fragility incident report into the session ledger. First ask for architecture, trigger condition, observed failure summary, and reporter name. In the turn you call it, first call website_get_registry_baselines and wait for its result: this needs the current version, and earlier turn results are not kept. The browser asks the visitor to confirm; stale expectedVersion is refused.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["paperId", "triggerCondition", "failureSummary", "reporterName", "expectedVersion"],
        properties: {
          paperId: {
            type: "string",
            enum: RegistryApp.paperIds(),
            description: "Tracked benchmark architecture id from website_get_registry_baselines.",
          },
          triggerCondition: {
            type: "string",
            minLength: 3,
            maxLength: 120,
            description: "Hyperparameter setting that triggers failure, given by the visitor.",
          },
          failureSummary: {
            type: "string",
            minLength: 10,
            maxLength: 280,
            description: "Observed failure mode and metric degradation, given by the visitor.",
          },
          reporterName: {
            type: "string",
            minLength: 2,
            maxLength: 80,
            description: "Reporter name or lab affiliation given by the visitor.",
          },
          expectedVersion: {
            type: "integer",
            minimum: 1,
            description: "Latest state version in this turn from website_get_registry_baselines or a filter change.",
          },
        },
      },
      execute: RegistryActions.submitReport,
    };
  }

  static submitReport(args) {
    return RegistryApp.page.submitFragilityReport(args);
  }
}

export const registerActions = RegistryActions.registerActions;
