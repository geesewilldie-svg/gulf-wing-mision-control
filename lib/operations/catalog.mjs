import { acquisitionAgent } from "./client-acquisition.mjs";
import { successAgent } from "./client-success.mjs";
import { complianceAgent } from "./campaign-compliance.mjs";
import { performanceAgent } from "./performance-analyst.mjs";
import { managerAgent } from "./campaign-manager.mjs";
import { contentAgent } from "./content-marketing.mjs";
import { groupResearchAgent } from "./group-research.mjs";
import { quantumCoordinator } from "./quantum-coordination.mjs";
import { financeAgent } from "./quantum-finance.mjs";
import { executiveAgent } from "./quantum-executive.mjs";
// Shared logical workers; no paid model/provider subscriptions are required.
export const divisions = [
  "Executive",
  "Sales & Client Acquisition",
  "Platform Access",
  "Account Provisioning",
  "Operations",
  "Intelligence",
];
export const agents = [
  ["director", "Sales director", "Sales & Client Acquisition", "summary"],
  acquisitionAgent,
  successAgent,
  complianceAgent,
  performanceAgent,
  managerAgent,
  groupResearchAgent,
  contentAgent,
  quantumCoordinator,
  executiveAgent,
  financeAgent,
  ["social", "Social listening", "Sales & Client Acquisition", "research"],
  [
    "commercial",
    "Commercial cleaning development",
    "Sales & Client Acquisition",
    "score",
  ],
  ["luxury", "Luxury vacation rentals", "Sales & Client Acquisition", "score"],
  [
    "residential",
    "Rental and residential development",
    "Sales & Client Acquisition",
    "score",
  ],
  [
    "property-care",
    "Property care and maintenance",
    "Sales & Client Acquisition",
    "score",
  ],
  [
    "partnerships",
    "Property manager and vendor partnerships",
    "Sales & Client Acquisition",
    "research",
  ],
  [
    "directories",
    "Official directories and associations",
    "Sales & Client Acquisition",
    "import",
  ],
  [
    "procurement",
    "Bids and procurement",
    "Sales & Client Acquisition",
    "research",
  ],
  [
    "marketplaces",
    "Marketplace discovery",
    "Sales & Client Acquisition",
    "research",
  ],
  [
    "communications",
    "Communications and follow-up",
    "Sales & Client Acquisition",
    "draft",
  ],
  [
    "qualification",
    "Qualification and appointments",
    "Sales & Client Acquisition",
    "score",
  ],
  ["intelligence", "Sales intelligence and quality", "Intelligence", "score"],
  [
    "desktop",
    "Platform access and desktop operations",
    "Platform Access",
    "desktop",
  ],
  ["accounts", "Free account provisioning", "Account Provisioning", "account"],
  ["handoff", "Service Pro operations handoff", "Operations", "handoff"],
];
export const channels = [
  [
    "website",
    "Official company website",
    "connected",
    "Signed intake only; no outbound dispatch",
  ],
  [
    "business-email",
    "Business email",
    "assisted-only",
    "Draft export; authorized mailbox OAuth and delivery adapter required",
  ],
  ...[
    "Facebook groups/pages/Messenger",
    "X",
    "Nextdoor",
    "LinkedIn",
    "Instagram/Threads",
    "Reddit",
    "Local forums",
    "Classifieds",
    "Google Business Profile",
    "Google Maps",
    "Official company sites",
    "Airbnb/Vrbo partnerships",
    "Yelp",
    "Angi",
    "Thumbtack",
    "Bark",
    "Neighbor.com",
    "Trade associations",
    "Vendor portals",
    "Procurement portals",
    "Web quote forms",
    "Opted-in SMS",
    "Opted-in WhatsApp",
  ].map((n, i) => [
    "channel-" + i,
    n,
    "assisted-only",
    n === "Neighbor.com"
      ? "Storage/parking operator leads only when relevant"
      : "Official permitted access, eligibility, pricing and scope must be verified",
  ]),
  [
    "government-csv",
    "Government records CSV",
    "connected",
    "Operator upload; source attribution and preview required",
  ],
];
export const actions = [
  "summary",
  "research",
  "score",
  "draft",
  "import",
  "account",
  "handoff",
  "desktop",
];
export const weights = {
  intent: 35,
  local: 20,
  fit: 20,
  potential: 15,
  quality: 10,
};
export function scoreLead(facts, configured = weights) {
  return Object.entries(configured).reduce(
    (n, [k, v]) => n + (facts?.[k] === true ? v : 0),
    0,
  );
}
export function priority(score) {
  return score >= 75 ? "priority" : score >= 50 ? "review" : "research-only";
}

