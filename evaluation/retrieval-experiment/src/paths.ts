import path from "node:path";
import { fileURLToPath } from "node:url";

export const EXPERIMENT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const WORK = path.join(EXPERIMENT, ".work");
export const RESULTS = path.join(EXPERIMENT, "results");
export const DATASETS = path.join(EXPERIMENT, "datasets");
