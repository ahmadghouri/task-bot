import { define, lease, ObjectId, project, Schema, task } from "./shared.js";

export const PREVIEW_STATES = ["requested", "starting", "running", "stopped", "failed"];

const part = (fields) => new Schema(fields, { _id: false });
const seenProcess = part({ pid: Number, created: Number, file: String });

// One preview of a task's branch, from the owner's click to its end. Every change of `state` goes through src/services/previews.js.
export const Preview = define("Preview", "previews", {
  project, task,
  state: { type: String, enum: PREVIEW_STATES, default: "requested" },
  live: { type: Boolean, default: true }, // follows state; the unique indexes need it
  host: { type: String, required: true }, // PC it runs on
  slot: Number, // 1..MAX_PREVIEWS while live; gives the port
  requested_by: { type: ObjectId, ref: "User" },
  expires_at: { type: Date, required: true }, // of the request, later of the preview itself

  // What the owner saw when starting it. The supervisor builds it again and compares.
  hash: { type: String, required: true },
  config_hash: { type: String, required: true }, // tells the next start whether the commands changed
  worktree: { type: String, required: true },
  head: { type: String, required: true },
  phone: Boolean,
  public: Boolean,

  leases: { run: lease },
  stop_requested: Boolean,
  phase: { type: String, enum: ["setup", "services", "links"] }, // while starting
  port: Number, // of the gateway
  urls: part({ local: String, phone: String, public: String }),
  // pid is the launcher's (src/preview/launch.js), known = what it started; both are only used to end them after a crash.
  services: { type: [part({
    name: String, port: Number, pid: Number, pid_started_at: Date, known: { type: [seenProcess], default: undefined },
    output: { type: String, maxlength: 4000 }, // redacted end of the log
  })], default: undefined },
  now: part({ head: String, dirty: Boolean }), // the folder as last seen; differs from `head` when work went on
  note: { type: String, maxlength: 500 }, // something that did not work but did not stop the preview
  attention: { type: String, maxlength: 500 }, // it could not be ended for certain, the owner has to look

  started_at: Date,
  ready_at: Date,
  last_used_at: Date,
  finished_at: Date,
  code: String, // why it ended
  message: { type: String, maxlength: 1000 },
  delete_at: Date,
}, [
  [{ task: 1 }, { unique: true, name: "live_task", partialFilterExpression: { live: true } }],
  [{ host: 1, slot: 1 }, { unique: true, partialFilterExpression: { slot: { $type: "number" } } }],
  [{ live: 1, host: 1 }],
  [{ task: 1, created_at: -1 }],
  [{ project: 1, created_at: -1 }],
  [{ delete_at: 1 }, { expireAfterSeconds: 0 }],
]);
