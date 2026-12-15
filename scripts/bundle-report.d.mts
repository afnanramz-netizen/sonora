export function extractChunks(manifestText: string): string[];
export function routeOf(manifestPath: string, appDir: string): string;
export function report(root: string): { sharedKb: number; shared: number; rows: { route: string; files: number; gzipKb: number; ownKb: number }[] };
