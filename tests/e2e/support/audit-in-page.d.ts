export interface PageAudit {
  path: string;
  counts: { interactive: number; headings: number };
  names: string[];
  images: string[];
  ids: string[];
  headings: string[];
  landmarks: string[];
  targets: string[];
  contrast: string[];
  controls: string[];
  skipped: { text: number; controls: number; picture: number };
  motion: { running: number; total: number };
}
export function auditInPage(): PageAudit;
