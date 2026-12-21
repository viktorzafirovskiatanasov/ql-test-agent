// The deployment gate. Jira is the source of truth.
// "Deploy to testing server" WAITS for deployment: tests are written, not run. "QA on testing server" is deployed: tests may run.
import { redact, settings } from "./config.js";
import { getTicket as jiraGetTicket } from "./jira.js";
import { getTicket, setTicketStatus } from "./store.js";

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

export const deployedStatuses = (): string[] => settings().deployedStatuses ?? ["QA on testing server"];

export function isDeployed(status: string, allowed: string[] = deployedStatuses()): boolean {
  return allowed.some((s) => norm(s) === norm(status));
}

export const waitingStatuses = (): string[] => settings().waitingStatuses ?? ["Deploy to testing server"];
export const isWaiting = (status: string): boolean => isDeployed(status, waitingStatuses());
export const canGenerate = (status: string): boolean => isWaiting(status) || isDeployed(status);

/**
 * Reads the ticket's status from Jira right now. The stored status can be old, so it is never enough:
 * when Jira cannot be reached, the answer is no.
 */
async function liveStatus(key: string): Promise<string> {
  let status: string;
  try {
    status = (await jiraGetTicket(key)).status;
  } catch (e) {
    throw new Error(`Cannot read the status of ${key} from Jira, so nothing was started. ${redact((e as Error).message)}`, { cause: e });
  }
  if (getTicket(key)) setTicketStatus(key, status);
  return status;
}

/** Before a run: throws unless the ticket is deployed to the test server. */
export async function assertDeployed(key: string): Promise<void> {
  const status = await liveStatus(key);
  if (!isDeployed(status)) throw new Error(`${key} is not deployed to the test server yet: its Jira status is "${status}". Tests run only in: ${deployedStatuses().join(", ")}.`);
}

/** Before a generation: throws unless the ticket waits for deployment or is deployed. */
export async function assertCanGenerate(key: string): Promise<void> {
  const status = await liveStatus(key);
  if (!canGenerate(status)) throw new Error(`Tests are written only for tickets in: ${[...waitingStatuses(), ...deployedStatuses()].join(", ")}. ${key} is in "${status}".`);
}
