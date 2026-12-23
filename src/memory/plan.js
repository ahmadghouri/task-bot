// Pure rules of the append-only memory: which entry closes which, and what is still current.
import { MAX_ENTRIES, MAX_WITH_CLOSING } from "../domain/memory.js";
import { BotError } from "../errors.js";

const target = (e) => e.supersedes ?? e.resolves;

// Adds `state`: current, superseded, resolved, or closing_note (it only says why an entry was closed).
export function withState(entries) {
  const bySeq = new Map(entries.map((e) => [e.seq, e]));
  const closed = new Map(entries.filter(target).map((e) => [target(e), { state: e.supersedes ? "superseded" : "resolved", closed_by: e.seq }]));
  return entries.map((e) => ({
    ...e,
    state: e.resolves && bySeq.get(e.resolves)?.kind === e.kind ? "closing_note" : "current",
    ...closed.get(e.seq),
  }));
}

const invalid = (message) => new BotError("MEMORY_INVALID", `${message} Kuch save nahi hua.`);

// existing + inputs [{ kind, text, supersedes, resolves }] -> the new entries with their numbers.
export function planEntries(existing, inputs) {
  const all = [...existing];
  const added = [];
  for (const input of inputs) {
    const now = withState(all);
    const entry = { ...input };
    if (entry.supersedes && entry.resolves) throw invalid("supersedes aur resolves ek saath nahi ho sakte.");
    const ref = target(entry);
    const old = ref && now.find((e) => e.seq === ref);
    if (ref && !old) throw invalid(`M${ref} is task mein nahi hai.`);
    if (old && old.state !== "current") throw invalid(`M${ref} pehle se band hai (${old.state}${old.closed_by ? `, M${old.closed_by}` : ""}).`);
    entry.kind ||= old?.kind;
    if (!entry.kind) throw invalid("kind lazmi hai (sirf supersedes/resolves ke saath chhor sakte ho).");
    if (entry.supersedes && entry.kind !== old.kind) throw invalid(`M${ref} '${old.kind}' hai, usay '${entry.kind}' se supersede nahi kar sakte.`);
    if (!ref) {
      if (now.some((e) => e.state === "current" && e.kind === entry.kind && e.text === entry.text)) continue; // a repeated call
      // There is one next step at a time.
      if (entry.kind === "next_step") entry.supersedes = now.findLast((e) => e.kind === "next_step" && e.state === "current")?.seq;
    }
    if (all.length >= (target(entry) ? MAX_WITH_CLOSING : MAX_ENTRIES))
      throw new BotError("MEMORY_FULL", `Is task ki memory bhar chuki hai (${all.length} entries). Purani entries ko supersedes/resolves se band karo. Kuch save nahi hua.`);
    entry.seq = (all.at(-1)?.seq || 0) + 1;
    all.push(entry);
    added.push(entry);
  }
  return added;
}
