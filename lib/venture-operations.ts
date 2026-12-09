import { ventures } from "./demo";
export const operatingVentures = [
  ventures[0],
  ventures[2],
  ventures[3],
  ventures[4],
  ventures[5],
  ventures[6],
  ventures[7],
] as const;
export type OperatingVenture = (typeof operatingVentures)[number];
export const recordStatuses = [
  "Planned",
  "In progress",
  "Blocked",
  "Complete",
  "Archived",
] as const;
export type OperatingRecord = {
  id: string;
  venture: OperatingVenture;
  title: string;
  category: string;
  owner: string;
  due: string;
  status: (typeof recordStatuses)[number];
  notes: string;
  checks: { label: string; done: boolean }[];
};
export type Operations = { revision: number; records: OperatingRecord[] };
// Shared enterprise review categories. These are planning records, not verified approvals.
export const enterpriseDepartments = [
  [
    "Executive management",
    "Governance decision",
    "Strategy, objectives and executive priorities"
  ],
  [
    "Finance & treasury",
    "Finance review",
    "Cash, budgets, liabilities and capital allocation"
  ],
  [
    "Legal & compliance",
    "Compliance review",
    "Entity records, contracts, insurance and filing deadlines"
  ],
  [
    "Human resources",
    "Workforce review",
    "Recruiting, onboarding, training and staffing"
  ],
  [
    "Operations",
    "Operations review",
    "Schedules, productivity, service delivery and exceptions"
  ],
  [
    "Sales",
    "Sales review",
    "Leads, proposals and revenue opportunities"
  ],
  [
    "Marketing",
    "Marketing review",
    "Campaigns, websites and acquisition performance"
  ],
  [
    "Customer relations",
    "Customer review",
    "Retention, feedback and complaint resolution"
  ],
  [
    "Procurement",
    "Procurement review",
    "Vendor, supplies and equipment decisions"
  ],
  [
    "Technology",
    "Technology review",
    "Product development, infrastructure and cybersecurity"
  ],
  [
    "Quality assurance",
    "Quality review",
    "Inspection standards and corrective action"
  ],
  [
    "Expansion & strategy",
    "Entity readiness",
    "Market validation and launch readiness"
  ],
  [
    "Investor relations",
    "Investor review",
    "Funding evidence, projections and reporting"
  ],
  [
    "Risk management",
    "Risk review",
    "Operational, financial, legal and security risks"
  ]
] as const;
export const groupVentureDesks: readonly OperatingVenture[] = operatingVentures.filter(
  (venture) => venture !== "Future Ventures",
);

export function summarizeEnterprise(data: Operations, today: string) {
  const records = data.records.filter((r) => groupVentureDesks.includes(r.venture));
  const open = records.filter((r) => !["Complete", "Archived"].includes(r.status));
  return {
    open: open.length,
    blocked: open.filter((r) => r.status === "Blocked").length,
    overdue: open.filter((r) => r.due !== "" && r.due < today).length,
    reviews: open.reduce((count, r) => count + r.checks.filter((c) => !c.done).length, 0),
    governance: open.filter((r) => r.venture === ventures[0] &&
      ["Governance decision", "Compliance review", "Entity readiness", "Risk review", "Finance review", "Investor review"].includes(r.category)).length,
    records: open,
  };
}
export const ventureProfiles: Record<
  OperatingVenture,
  {
    code: string;
    title: string;
    description: string;
    categories: string[];
    checks: string[];
    source: string;
  }
> = {
  [ventures[0]]: {
    code: "GROUP / GOVERNANCE",
    title: "One group. Clear accountability.",
    description:
      "Coordinate entity decisions, shared resources, evidence and expansion gates across Gulf Wing.",
    categories: [
      "Governance decision",
      "Finance review",
      "Shared resource",
      "Entity readiness",
      ...enterpriseDepartments.map((department) => department[1]).filter(
        (category) => !["Governance decision", "Finance review", "Entity readiness"].includes(category),
      ),
    ],
    checks: [
      "Entity and authority evidence reviewed",
      "Actual cash and obligations reconciled",
      "Owner capacity and responsible lead reviewed",
      "Decision and supporting evidence recorded",
    ],
    source:
      "Financial Methodology · model controls and investor data-room checklist",
  },
  Aviation: {
    code: "AVIATION / GROUND SERVICES",
    title: "Precision on the ground.",
    description:
      "Aircraft cleaning, cabin readiness and facility-service planning, with site-specific access and aircraft-care controls.",
    categories: [
      "Aircraft cleaning",
      "Cabin readiness",
      "Facility service",
      "Access / insurance review",
    ],
    checks: [
      "Written operator / FBO and work-area authorization reviewed",
      "Aviation liability and care / custody / control evidence reviewed",
      "Approved methods, chemicals and trained personnel confirmed",
      "FOD, aircraft proximity and wastewater controls reviewed",
      "Customer scope and acceptance recorded",
    ],
    source:
      "Aviation Business Plan · access, insurance and operating readiness",
  },
  "Security Operations": {
    code: "SECURITY / MISSION DESK",
    title: "Prepared. Accountable. Mission focused.",
    description:
      "Plan UAS documentation, protective-service assignments, equipment readiness and incident follow-up in one mission desk.",
    categories: [
      "UAS documentation",
      "Protective assignment",
      "Equipment readiness",
      "Incident follow-up",
    ],
    checks: [
      "Customer scope and assignment authority documented",
      "Applicable agency / personnel credentials reviewed",
      "UAS pilot, aircraft and airspace requirements reviewed if applicable",
      "Insurance, personnel and equipment readiness reviewed",
      "Deliverable, incident and customer handover recorded",
    ],
    source:
      "Security Operations Business Plan · core strategy and operating controls",
  },
  Technologies: {
    code: "TECHNOLOGY / PRODUCT PORTFOLIO",
    title: "Build. Verify. Release deliberately.",
    description: "Track NEXUS Mission Control, Service Pro, Core and independent R&D product readiness without merging their operations.",
    categories: ["Product milestone", "Release gate", "Security review", "Integration review", "IP / licensing", "Cost review", "Incident follow-up"],
    checks: ["Existing working code and branch history preserved", "Test evidence and rollback plan reviewed", "Security, privacy and intellectual property reviewed", "Costs and deployment authorization documented"],
    source: "Product readiness and release controls",
  },
  "Mobile Laundry": {
    code: "LAUNDRY / SERVICE DESK",
    title: "Every load accounted for.",
    description: "Plan laundry services, linen inventory, pickup and delivery routes, equipment and customer commitments.",
    categories: ["Launch readiness", "Linen inventory", "Pickup / delivery", "Equipment readiness", "Service contract", "Route profitability", "Quality review"],
    checks: ["Service scope and linen counts confirmed", "Capacity, equipment and transport reviewed", "Insurance and customer agreements reviewed", "Costs and quality evidence recorded"],
    source: "Laundry capacity and operating readiness review",
  },
  "Lawn & Landscape": {
    code: "LANDSCAPE / SERVICE DESK",
    title: "Reliable service. Clear scope.",
    description: "Plan property care, crews, equipment, recurring contracts, estimates and route economics.",
    categories: ["Launch readiness", "Property service", "Recurring contract", "Crew / route", "Equipment readiness", "Estimate review", "Quality review"],
    checks: ["Property access and customer scope documented", "Personnel, equipment and site safety reviewed", "Applicable insurance and licensing reviewed", "Job costs and service acceptance recorded"],
    source: "Landscape service readiness review",
  },
  "Future Ventures": {
    code: "VENTURES / INCUBATION",
    title: "Explore deliberately. Expand with evidence.",
    description:
      "Keep new opportunities in discovery until demand, funding, capacity and approvals support a separate launch decision.",
    categories: [
      "Opportunity",
      "Market validation",
      "Feasibility",
      "Launch decision",
    ],
    checks: [
      "Demand evidence and defined service scope recorded",
      "Standalone downside case and funding reviewed",
      "Legal, site and insurance requirements reviewed",
      "Staffing and owner capacity reviewed",
      "Explicit launch decision recorded",
    ],
    source:
      "Financial Methodology and Security Business Plan · conditional expansion gates",
  },
};
const object = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
function str(x: unknown, max: number, required = false): string {
  if (typeof x !== "string" || x.length > max || (required && !x.trim()))
    throw new Error("Invalid operating record text.");
  return x.trim();
}
export function validOperations(value: unknown): Operations {
  if (
    !object(value) ||
    !Number.isSafeInteger(value.revision) ||
    (value.revision as number) < 0 ||
    !Array.isArray(value.records) ||
    value.records.length > 1000
  )
    throw new Error("Invalid operations backup or revision.");
  const ids = new Set<string>();
  const records = value.records.map((r): OperatingRecord => {
    if (
      !object(r) ||
      !operatingVentures.includes(r.venture as OperatingVenture) ||
      !recordStatuses.includes(r.status as OperatingRecord["status"])
    )
      throw new Error("Invalid venture or status.");
    const venture = r.venture as OperatingVenture;
    const id = str(r.id, 80, true);
    if (!/^[a-zA-Z0-9-]+$/.test(id) || ids.has(id))
      throw new Error("Invalid or duplicate record ID.");
    ids.add(id);
    const due = str(r.due, 10);
    if (
      due &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(due) ||
        !Number.isFinite(Date.parse(due)) ||
        new Date(due).toISOString().slice(0, 10) !== due)
    )
      throw new Error("Invalid due date.");
    if (
      !ventureProfiles[venture].categories.includes(r.category as string) ||
      !Array.isArray(r.checks) ||
      r.checks.length > 12
    )
      throw new Error("Invalid category or checklist.");
    return {
      id,
      venture,
      title: str(r.title, 120, true),
      category: r.category as string,
      owner: str(r.owner, 100),
      due,
      status: r.status as OperatingRecord["status"],
      notes: str(r.notes, 4000),
      checks: r.checks.map((c) => {
        if (!object(c) || typeof c.done !== "boolean")
          throw new Error("Invalid checklist.");
        return { label: str(c.label, 180, true), done: c.done };
      }),
    };
  });
  return { revision: value.revision as number, records };
}
