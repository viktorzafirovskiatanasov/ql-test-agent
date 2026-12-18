import type { RepoType } from "./config.js";

export type ChangeType = RepoType | "other";

/** Classifies one changed file by its path and the type of the repo it is in. */
export function classifyFile(path: string, repoType: RepoType): ChangeType {
  const p = path.replace(/\\/g, "/").toLowerCase();
  switch (repoType) {
    case "db":
      return p.endsWith(".sql") ? "db" : "other";
    case "dashboards":
      return p.endsWith(".json") && p.includes("dashboards/") ? "dashboards" : "other";
    case "website":
      return p.includes("wp-content/") ? "website" : "other";
    case "citm":
      return "citm";
  }
}

/** The change type of a whole set of files: the types present, or "other" if none match. */
export function classifyChange(files: { path: string; repoType: RepoType }[]): ChangeType[] {
  const types = new Set(files.map((f) => classifyFile(f.path, f.repoType)).filter((t) => t !== "other"));
  return types.size ? [...types] : ["other"];
}
