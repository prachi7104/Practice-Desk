import { loadEnv } from "vite";

/** Loads .env.local, as the app does. The live run needs it to sign in and to count model calls. */
export default function setup() {
  Object.assign(process.env, { ...loadEnv("test", process.cwd(), ""), ...process.env });
}
