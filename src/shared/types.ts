export const COMPONENT_KEYS = [
  "system_prompt",
  "guardrails",
  "memory",
  "tool_guidance",
  "subagents",
  "skills",
  "scripts",
  "plugins",
] as const;

export type ComponentKey = (typeof COMPONENT_KEYS)[number];

export interface ComponentMetadata {
  key: ComponentKey;
  slot: `c${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;
  label: string;
  surfacePath: string;
  roleSummary: string;
  capabilityUnlocked: string;
  multiFile: boolean;
}

export const COMPONENT_METADATA: Record<ComponentKey, ComponentMetadata> = {
  system_prompt: {
    key: "system_prompt",
    slot: "c1",
    label: "System Prompt",
    surfacePath: "systemprompt.md",
    roleSummary: "Always-on base role, tone, and high-level objective.",
    capabilityUnlocked: "Establishes baseline identity and task framing on every turn.",
    multiFile: false,
  },
  guardrails: {
    key: "guardrails",
    slot: "c2",
    label: "Guardrails",
    surfacePath: "guardrails.md",
    roleSummary: "Always-on prompt-level constraints, refusal rules, and skill triggers.",
    capabilityUnlocked: "Steers safety boundaries and triggers skills via prompt guidance.",
    multiFile: false,
  },
  memory: {
    key: "memory",
    slot: "c3",
    label: "Memory",
    surfacePath: "LongTermMEMORY.md",
    roleSummary: "Always-on persistent facts loaded and updated via MemoryStore.",
    capabilityUnlocked: "Carries facts across turns without hardcoding them in c1.",
    multiFile: false,
  },
  tool_guidance: {
    key: "tool_guidance",
    slot: "c4",
    label: "Tool Guidance",
    surfacePath: "tool_descriptions/tool_guidance.md",
    roleSummary: "Always-on instructions on when and how to invoke native tools.",
    capabilityUnlocked: "Reduces tool-selection and argument errors on local models.",
    multiFile: false,
  },
  subagents: {
    key: "subagents",
    slot: "c5",
    label: "Subagents",
    surfacePath: "sub_agents/<name>/AGENT.md",
    roleSummary: "On-demand delegated roles executed in isolated child contexts.",
    capabilityUnlocked: "Delegates focused subtasks without bloating parent context.",
    multiFile: true,
  },
  skills: {
    key: "skills",
    slot: "c6",
    label: "Skills",
    surfacePath: "skills/<name>/SKILL.md",
    roleSummary: "On-demand reusable workflows loaded via progressive disclosure.",
    capabilityUnlocked: "Keeps specialized procedures out of context until needed.",
    multiFile: true,
  },
  scripts: {
    key: "scripts",
    slot: "c7",
    label: "Scripts",
    surfacePath: "scripts/<name>.py",
    roleSummary: "Executable Python helpers invoked through ScriptRunner.",
    capabilityUnlocked: "Offloads exact computation and parsing from LLM generation.",
    multiFile: true,
  },
  plugins: {
    key: "plugins",
    slot: "c8",
    label: "Plugins",
    surfacePath: "plugin/<name>.ts",
    roleSummary: "Typed middleware hooks executed in per-run worker_threads.",
    capabilityUnlocked: "Enforces deterministic transforms or vetoes the model cannot skip.",
    multiFile: true,
  },
};

export interface ManifestEntry {
  relPath: string;
  sha256: string;
}

export type SnapshotManifest = Record<ComponentKey, ManifestEntry[]>;

export interface SnapshotRecord {
  snapshotId: string;
  parentSnapshotId: string | null;
  name: string;
  description: string;
  manifest: SnapshotManifest;
  disabledComponents: ComponentKey[];
  surfaceVersion: string;
  isSeed: boolean;
  createdAt: string;
}

export interface SnapshotWithFiles extends SnapshotRecord {
  files: Record<ComponentKey, Array<{ relPath: string; sha256: string; content: string }>>;
}

export interface SnapshotEdit {
  component: ComponentKey;
  relPath: string;
  content: string | null;
}

export interface CreateSnapshotRequest {
  parentSnapshotId: string | null;
  name: string;
  description?: string;
  edits: SnapshotEdit[];
  disabledComponents?: ComponentKey[];
}

export interface ComponentBudgetConfig {
  numCtx: number;
  maxToolIterations: number;
  maxToolRepairRetries: number;
  maxSubagentDepth: number;
  maxTotalStepsPerTurn: number;
  turnTimeoutMs: number;
}

export type RunConfigOverrides = Partial<ComponentBudgetConfig>;

export type RunStatus = "idle" | "running" | "completed" | "cancelled" | "error";

export interface RunRecord {
  runId: string;
  parentRunId: string | null;
  snapshotId: string;
  modelTag: string;
  config: ComponentBudgetConfig;
  status: RunStatus;
  treeRelPath: string;
  deltaRelPath: string;
  trajectoryRelPath: string;
  createdAt: string;
  finishedAt: string | null;
}

export type TurnStatus = "running" | "completed" | "cancelled" | "error";

export interface TurnRecord {
  turnId: string;
  runId: string;
  seq: number;
  userMessage: string;
  assistantMessage: string | null;
  memoryShaBefore: string | null;
  memoryShaAfter: string | null;
  status: TurnStatus;
  createdAt: string;
  finishedAt: string | null;
}

export interface EnvelopeSegment {
  segmentId: string;
  stepId: string;
  component: ComponentKey;
  snapshotId: string;
  relPath: string;
  operation: "append" | "replace" | "filter" | "tool-register";
  content: string;
  approxTokens: number;
  truncated: boolean;
}

export interface OfferedCatalog {
  subagents: Array<{ name: string; description: string }>;
  skills: Array<{ name: string; description: string }>;
  scripts: Array<{ name: string; description: string }>;
}

export interface TurnEnvelope {
  runId: string;
  turnId: string;
  stepId: string;
  snapshotId: string;
  segments: EnvelopeSegment[];
  offered: OfferedCatalog;
  totalApproxTokens: number;
  budgetLimitTokens: number;
  truncatedComponents: ComponentKey[];
}

export interface OllamaMetrics {
  loadDurationNs: number;
  promptEvalCount: number;
  evalCount: number;
  doneReason: string;
}

export interface EnvelopeSegmentPatch {
  component: ComponentKey;
  operation: "append" | "replace" | "filter";
  relPath: string;
  content: string;
}

export interface PluginHookVeto {
  veto: true;
  reason: string;
}

export interface PluginHookTransform {
  transform: EnvelopeSegmentPatch[];
}

export type PluginHookResult = PluginHookVeto | PluginHookTransform | undefined;

export interface PluginBeforeAssembleInput {
  runId: string;
  turnId: string;
  stepId: string;
  segments: ReadonlyArray<Readonly<EnvelopeSegment>>;
}

export interface PluginBeforeToolCallInput {
  runId: string;
  turnId: string;
  stepId: string;
  toolName: string;
  args: Readonly<Record<string, unknown>>;
}

export interface PluginAfterToolCallInput {
  runId: string;
  turnId: string;
  stepId: string;
  toolName: string;
  args: Readonly<Record<string, unknown>>;
  output: unknown;
}

export interface PluginAfterModelResponseInput {
  runId: string;
  turnId: string;
  stepId: string;
  content: string;
  toolCallCount: number;
}

export interface HarnessPlugin {
  name: string;
  beforeAssemble?: (
    input: Readonly<PluginBeforeAssembleInput>,
  ) => PluginHookResult | Promise<PluginHookResult>;
  beforeToolCall?: (
    input: Readonly<PluginBeforeToolCallInput>,
  ) => PluginHookResult | Promise<PluginHookResult>;
  afterToolCall?: (
    input: Readonly<PluginAfterToolCallInput>,
  ) => PluginHookResult | Promise<PluginHookResult>;
  afterModelResponse?: (
    input: Readonly<PluginAfterModelResponseInput>,
  ) => PluginHookResult | Promise<PluginHookResult>;
}

export type TrajectoryEventType =
  | "run_started"
  | "envelope_assembled"
  | "budget_truncated"
  | "budget_overflow"
  | "model_request"
  | "model_response"
  | "tool_call_invalid"
  | "tool_executed"
  | "plugin_hook"
  | "subagent_started"
  | "subagent_finished"
  | "memory_updated"
  | "run_finished"
  | "run_error";

export interface TrajectoryEvent {
  schema_version: 1;
  seq: number;
  timestamp: string;
  run_id: string;
  turn_id: string;
  step_id: string;
  parent_step_id: string | null;
  snapshot_id: string;
  event_type: TrajectoryEventType;
  component: ComponentKey | "system";
  secondary_component?: ComponentKey;
  payload: Record<string, unknown>;
}

export interface StarterPromptEntry {
  level: string;
  snapshotName: string;
  title: string;
  prompt: string;
  expectedComponents: ComponentKey[];
}

export interface RunDetailResponse {
  run: RunRecord;
  snapshot: SnapshotWithFiles;
  turns: TurnRecord[];
  events: TrajectoryEvent[];
}
