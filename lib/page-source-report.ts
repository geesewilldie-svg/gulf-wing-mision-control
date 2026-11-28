export type PageSourceReport = {
  linkTargets?: {
    url: string;
    label: string;
    relation: "same-origin" | "other-origin";
  }[];
  kind: "html" | "plain-text";
  title: string | null;
  description: string | null;
  headings: { level: number; text: string }[];
  links: number;
  scripts: number;
  images: number;
  forms: number;
  scannedNodes: number;
  truncated: boolean;
};
