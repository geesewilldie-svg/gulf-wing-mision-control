export const scopes = [
  "Personal",
  "Co-hosting",
  "Holding company",
  "Aviation",
  "Security Operations",
  "Future ventures",
] as const;
export type Scope = (typeof scopes)[number];
export type TaskState =
  | "accepted"
  | "queued"
  | "running"
  | "verifying"
  | "completed"
  | "paused"
  | "waiting"
  | "failed"
  | "cancelled";
export type NexusTask = {
  id: string;
  revision: number;
  request: string;
  scope: Scope;
  mode: "plan" | "development" | "quantum";
  state: TaskState;
  reason: string;
  output: string;
  createdAt: string;
  updatedAt: string;
  policyRevision: number;
};
export type MemoryRecord = {
  id: string;
  revision: number;
  kind: "fact" | "preference" | "instruction";
  scope: Scope;
  content: string;
  updatedAt: string;
  source: "owner";
  localOnly: true;
};
export type FoundationEvent = {
  id: number;
  taskId: string | null;
  type: string;
  at: string;
  detail: string;
};
export type FoundationSnapshot = {
  schemaVersion: 1;
  capabilities?: typeof foundationCapabilities;
  utilityBindings?: {
    scope: Scope;
    profileId: string;
    revision: number;
    packageId: string | null;
    previousPackageId: string | null;
    updatedAt: string;
  }[];
  utilityHistory?: {
    id: string;
    scope: Scope;
    profileId: string;
    bindingRevision: number;
    fromPackageId: string | null;
    toPackageId: string | null;
    kind: string;
    at: string;
  }[];
  utilityRuns?: {
    id: string;
    scope: Scope;
    profileId: string;
    bindingRevision: number;
    packageId: string | null;
    state: string;
    report: { source?: string; manifestHash?: string | null };
    createdAt: string;
    updatedAt: string;
  }[];
  durationApplications?: {
    runId: string;
    taskId: string;
    packageId: string;
    state: "passed" | "rolled-back";
  }[];
  durationRepairCandidates?: {
    taskId: string;
    packageId: string;
    failedRunId: string;
  }[];
  candidateVerifications?: {
    id: string;
    taskId: string;
    taskRevision: number;
    reviewId: string;
    reviewRevision: number;
    candidateHash: string;
    testRunId: string;
    profileId: string;
    profileVersion: number;
    state: string;
    createdAt: string;
    updatedAt: string;
    report: {
      passed?: number;
      failed?: number;
      tests?: { name: string; status: string; detail: string }[];
      error?: string;
      scope?: string;
    };
  }[];
  candidatePackages?: {
    id: string;
    taskId: string;
    taskRevision: number;
    verificationId: string;
    candidateHash: string;
    profileId: string;
    profileVersion: number;
    revision: number;
    state: string;
    manifestHash: string;
    createdAt: string;
    updatedAt: string;
  }[];
  candidateTestRuns?: {
    id: string;
    taskId: string;
    taskRevision: number;
    reviewId: string;
    candidateHash: string;
    state: string;
    createdAt: string;
    updatedAt: string;
    report: {
      engine?: string;
      passed?: number;
      failed?: number;
      tests?: { name: string; status: string; detail: string }[];
      error?: string;
      scope?: string;
    };
  }[];
  candidateReviews?: {
    id: string;
    taskId: string;
    taskRevision: number;
    candidateHash: string;
    revision: number;
    state: string;
    report: {
      typecheck?: string;
      compilerVersion?: string;
      diagnostics?: {
        file: string | null;
        line: number | null;
        code: number;
        message: string;
      }[];
      risks?: string[];
      testFiles?: string[];
      tests?: string;
      codeExecution?: string;
      failure?: string;
    };
    note: string;
    createdAt: string;
    updatedAt: string;
  }[];
  workerRuns?: {
    id: string;
    taskId: string;
    taskRevision: number;
    state: string;
    progress: number;
    startedAt: string;
    updatedAt: string;
    detail: string;
    pid?: number | null;
  }[];
  tasks: NexusTask[];
  memory: MemoryRecord[];
  policy: { revision: number; planningEnabled: boolean };
  events: FoundationEvent[];
  skills: {
    id: string;
    taskId: string;
    status: "draft";
    description: string;
  }[];
};
export function text(v: unknown, max: number) {
  if (typeof v !== "string" || !v.trim() || v.length > max || v.includes("\0"))
    throw Error("Enter text within the allowed length.");
  return v.trim();
}
export function scope(v: unknown): Scope {
  if (!scopes.includes(v as Scope))
    throw Error("Choose a supported workspace scope.");
  return v as Scope;
}

export const foundationCapabilities = [
  {
    id: "nexus.quantum.adaptive-goal", version: 1, mode: "quantum", health: "installed",
    prerequisites: ["controller session", "completed Quantum specialist review", "current owner and company planning permissions", "explicit workspace and evidence checkpoint"],
    inputSchema: {type:"object",required:["tenant","runId","scope","checkpoint"]},
    outputSchema: {type:"string",maxLength:40000},
    effects:["private evidence-linked advisory planning artifact"],
    cost:"deterministic local processing; no model or paid provider call",
    cancellation:"task, owner policy, company revision, stop sequence and evidence checkpoint fencing",
    verification:"read-back and exact reviewed evaluation/evidence binding",
    limitations:["No execution or independently verified forecast","New evidence requires a fresh checkpoint task"]
  },
  {
    id: "nexus.plan.local",
    version: 1,
    mode: "plan",
    health: "installed",
    prerequisites: [
      "controller session",
      "dispatch enabled",
      "configured and ready local model",
    ],
    inputSchema: {
      type: "object",
      required: ["request", "scope"],
      properties: {
        request: { type: "string", maxLength: 2000 },
        scope: { enum: scopes },
      },
    },
    outputSchema: { type: "string", maxLength: 40000 },
    effects: ["private planning artifact"],
    cost: "local compute; no paid fallback",
    cancellation: "cooperative abort plus task/policy revision fencing",
    verification: "SQLite artifact read-back; external claims unverified",
    limitations: [
      "No shell, browser or account actions",
      "Small local model context/output limits",
    ],
  },
  {
    id: "nexus.development.handoff",
    version: 1,
    mode: "development",
    health: "installed",
    prerequisites: ["controller session", "dispatch enabled"],
    inputSchema: {
      type: "object",
      required: ["request", "scope"],
      properties: {
        request: { type: "string", maxLength: 2000 },
        scope: { enum: scopes },
      },
    },
    outputSchema: {
      type: "object",
      required: [
        "parentTaskId",
        "objective",
        "permissions",
        "externalSpendLimit",
      ],
    },
    effects: ["private handoff artifact", "unvalidated skill draft"],
    cost: "deterministic local processing",
    cancellation: "task revision checked at commit",
    verification:
      "Handoff artifact saved; worker execution remains unavailable",
    limitations: [
      "No authenticated coding worker",
      "No skill activation or code execution",
    ],
  },
  {
    id: "nexus.codex.candidate",
    version: 1,
    mode: "development",
    health: "installed",
    prerequisites: [
      "Locally enabled pinned Codex CLI",
      "Dedicated ChatGPT sign-in",
      "Explicit one-use task-objective sharing consent",
      "Current task/policy revision",
    ],
    inputSchema: {
      type: "object",
      required: ["request", "scope"],
      properties: {
        request: { type: "string", maxLength: 2000 },
        scope: { enum: scopes },
      },
    },
    outputSchema: {
      type: "object",
      required: ["summary", "files", "testNotes"],
    },
    effects: [
      "Task objective sent to Codex using account quota",
      "Private candidate artifact and progress metadata",
    ],
    cost: "ChatGPT account limits apply; no API-key fallback",
    cancellation:
      "Owned process tree termination with unknown-outcome handling",
    verification:
      "Candidate schema and path checks only; tests/code execution not run",
    limitations: [
      "No live code application, test execution, promotion, merge or deployment",
      "Not approved for customer subscription embedding",
    ],
  },
] as const;
