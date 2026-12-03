import { SETTINGS } from "../schema/settings";

// Keys the config reference documents that the published schema does not list yet.
const REFERENCE_ONLY = [
  "modelSettings", "maxEffortLevel", "syncClaudeAiPlugins", "syncClaudeAiSkills", "desktopSessionCleanupPeriodDays",
  "autoCompactWindow", "bashOutputMaxChars", "crossSessionInbound", "enableWorkflows", "idleCompaction",
  "isolatePeerMachines", "maxProseWidth", "promptCacheTtl", "promptSuggestionEnabled", "remote", "subagentPromptCacheTtl",
  "switchModelsOnFlag", "terminalTitleFromRename", "timeFormat", "timeZone", "ultracode", "appendPlugins", "prependPlugins",
  "autoContinueAtUsageLimit", "bashEditDiffEnabled", "dialogExpiry", "feedbackDrafts", "modelPicker",
  "skipAutoPermissionPrompt", "spellcheck", "sshHostCommands", "allowClaudeInChromeWithManagedMcp", "allowedProviders",
  "deniedModels", "enforceAnthropicSignIn", "managedSourcesBehavior", "disableCommandPluginSources", "modelPricing",
  "claudeInChromeDefaultEnabled", "copyFullResponse", "copyOnSelect", "defaultToAgentsView", "leftArrowOpensAgents",
  "prStatusFooterEnabled", "keybindingFlavor", "taskOutputMaxChars",
];

export const KNOWN_KEYS: ReadonlySet<string> = new Set([...Object.keys(SETTINGS), ...REFERENCE_ONLY]);
