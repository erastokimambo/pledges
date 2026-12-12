// Cloudflare entry point. The runtime only accepts handlers as module exports, so the code lives in workerApp.ts.
import { workerHandler } from './workerApp';

export default workerHandler;
