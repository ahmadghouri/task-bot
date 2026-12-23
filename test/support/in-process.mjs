// The fake GitHub and Discord of mock.mjs inside the test process. Import it before anything from src/.
// No top-level await here: later imports would then load src/exec.js before the mock is in place.
export { edit, read, realFetch } from "./fake-files.mjs";
import "./mock.mjs";
