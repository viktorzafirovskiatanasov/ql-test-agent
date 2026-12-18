// `npm run serve`: start the local API for the desktop app.
import { startApi } from "./api.js";


if (process.env.ANTHROPIC_API_KEY) console.warn("WARNING: ANTHROPIC_API_KEY is set; generation will refuse to run (it would bill API usage).");
startApi();

