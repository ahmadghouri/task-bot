// Reads passed/failed counts from the summary of well-known test reporters.
import { stripVTControlCharacters } from "node:util";

const number = (text, word) => Number(text.match(new RegExp(`(\\d+) ${word}`))?.[1] || 0);
const summary = (text) => ({ passed: number(text, "passed"), failed: number(text, "failed") });

const REPORTERS = [
  // node:test, spec and TAP
  [/^(?:#|ℹ) tests \d+\n(?:#|ℹ) suites \d+\n(?:#|ℹ) pass (\d+)\n(?:#|ℹ) fail (\d+)$/gm, (m) => ({ passed: Number(m[1]), failed: Number(m[2]) })],
  // jest
  [/^Test Suites: .*\nTests: +(.*\d+ total)$/gm, (m) => summary(m[1])],
  // vitest
  [/^ *Test Files {2}.*\n *Tests {2}(.*\(\d+\))$/gm, (m) => summary(m[1])],
  // pytest: a test that breaks in its setup is an "error", it did not pass
  [/^(?:=+ )?((?:\d+ [a-z]+, )*\d+ [a-z]+) in \d+\.\d+s(?: \([\d:, a-z]+\))?(?: =+)?$/gm, (m) => {
    const { passed, failed } = summary(m[1]);
    return { passed, failed: failed + number(m[1], "errors?") };
  }],
];

// null when no summary is recognised, or when several are and it is unclear which one counts.
export function parseCounts(output) {
  const text = stripVTControlCharacters(output).replace(/\r/g, "").replace(/[ \t]+$/gm, "");
  const found = REPORTERS.flatMap(([re, read]) => [...text.matchAll(re)].map(read));
  return found.length === 1 ? found[0] : null;
}
