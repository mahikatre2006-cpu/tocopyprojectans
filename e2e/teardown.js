// After the run: remove the throwaway data, and make sure no server started by a test is left over.
import cleanup from "./cleanup.js";
import { killServer } from "./server-control.js";

export default async function teardown() {
  await cleanup();
  killServer(); // a test may have restarted the server; Playwright only knows the first one
}
