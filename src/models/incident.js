// Errors that the user's own apps report (docs/INCIDENTS.md). All text here was cleaned before it was stored, but it stays untrusted.
import { define, lease, ObjectId, project } from "./shared.js";

export const INCIDENT_STATES = ["open", "resolved", "ignored"];

// One report of an app: first the queue entry, afterwards one of the newest examples of its incident.
export const IncidentEvent = define("IncidentEvent", "incident_events", {
  project,
  event_id: { type: String, required: true, maxlength: 64 }, // made by the app; the same report sent twice counts once
  type: { type: String, required: true, maxlength: 60 },
  message: { type: String, default: "", maxlength: 2000 },
  stack: { type: String, default: "", maxlength: 8000 },
  environment: { type: String, required: true, maxlength: 30 },
  release: { type: String, maxlength: 100 },
  route: { type: String, maxlength: 200 },
  count: { type: Number, default: 1, min: 1 }, // repeats the app saw before it sent this
  incident: { type: ObjectId, ref: "Incident" }, // set in the same transaction that counts it
  status: { type: String, enum: ["received", "processed", "dropped", "failed"], default: "received" },
  attempts: { type: Number, default: 0 },
  next_attempt_at: { type: Date, default: Date.now }, // while it is being processed: when that claim ends
  last_error: String,
  expires_at: { type: Date, required: true },
}, [
  [{ project: 1, event_id: 1 }, { unique: true }],
  [{ status: 1, next_attempt_at: 1 }],
  [{ incident: 1, created_at: -1 }],
  [{ expires_at: 1 }, { expireAfterSeconds: 0 }],
]);

export const Incident = define("Incident", "incidents", {
  project,
  fingerprint: { type: String, required: true },
  type: { type: String, required: true, maxlength: 60 },
  message: { type: String, default: "", maxlength: 300 }, // without numbers, ids and quoted values
  frames: [String], // own code only, "src/orders.js:42", of the newest report
  environments: [String],
  releases: [String], // seen before the fix; a new one after the fix is a regression
  state: { type: String, enum: INCIDENT_STATES, default: "open" },
  resolved_at: Date, // for a merged fix: the time of the merge
  resolved_how: { type: String, enum: ["merged", "owner"] },
  count: { type: Number, default: 0 },
  first_seen_at: { type: Date, required: true },
  last_seen_at: { type: Date, required: true },
  task: { type: ObjectId, ref: "Task" }, // the current ticket
  previous_tasks: [{ type: ObjectId, ref: "Task" }],
  round: { type: Number, default: 0 }, // +1 when a new ticket is wanted after the old one
  ticket_at: Date,
  held_at: Date, // no ticket because of a limit
  expires_at: Date, // only without a ticket
}, [
  [{ project: 1, fingerprint: 1 }, { unique: true }],
  [{ project: 1, last_seen_at: -1 }],
  [{ project: 1, state: 1, last_seen_at: -1 }],
  [{ project: 1, ticket_at: 1 }],
  [{ project: 1, held_at: 1 }],
  [{ project: 1, expires_at: 1 }],
  [{ task: 1, state: 1 }, { sparse: true }],
  [{ expires_at: 1 }, { expireAfterSeconds: 0 }],
]);

// One per project: the lock for the ticket limit, and what the next summary has to tell.
export const IncidentState = define("IncidentState", "incident_states", {
  project,
  held_since: Date,
  summary_at: Date,
  dropped: { type: Number, default: 0 }, // reports without an incident since the last summary
  leases: { tickets: lease },
}, [[{ project: 1 }, { unique: true }], [{ held_since: 1 }, { sparse: true }]]);
