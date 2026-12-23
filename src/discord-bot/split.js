// Discord refuses messages over 2000 characters. Long text becomes a few messages, cut at line ends.
export const LIMIT = 2000;
const MAX_MESSAGES = 4;
const CUT = "\n… (baaqi yahan nahi samaya. Poora dekhne ke liye PC par task_status ya npm run report chalayein)";

// Cuts one long line without breaking a character in half.
function* pieces(line, size) {
  let part = "";
  for (const char of line) {
    if (part.length + char.length > size) { yield part; part = ""; }
    part += char;
  }
  yield part;
}

export function splitMessage(text) {
  const out = [];
  let current = "";
  for (const line of text.split("\n"))
    for (const part of pieces(line, LIMIT)) {
      if (current && current.length + 1 + part.length > LIMIT) { out.push(current); current = ""; }
      current = current ? `${current}\n${part}` : part;
    }
  if (current.trim()) out.push(current);
  const messages = out.filter((m) => m.trim());
  if (messages.length <= MAX_MESSAGES) return messages.length ? messages : ["(khali)"];
  const kept = messages.slice(0, MAX_MESSAGES);
  const [last] = pieces(kept.pop(), LIMIT - CUT.length);
  return [...kept, last + CUT];
}
