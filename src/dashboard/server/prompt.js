// Reads a password without showing it. From a terminal it is asked twice; otherwise the first line of stdin counts.
import readline from "node:readline";
import { Writable } from "node:stream";
import { BotError } from "../../errors.js";

const cancelled = () => new BotError("CANCELLED", "Password nahi mila. Kuch save nahi hua.");

async function readPiped(input) {
  let text = "";
  for await (const chunk of input.setEncoding("utf8")) {
    text += chunk;
    if (text.length > 10_000) throw cancelled();
  }
  const [line] = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (!line) throw cancelled();
  return line;
}

function ask(rl, output, question) {
  return new Promise((resolve, reject) => {
    output.write(question);
    const stop = () => reject(cancelled());
    rl.once("SIGINT", stop).once("close", stop);
    rl.question("", (answer) => {
      rl.off("SIGINT", stop).off("close", stop);
      output.write("\n");
      resolve(answer);
    });
  });
}

export async function readPassword({ input = process.stdin, output = process.stderr } = {}) {
  if (!input.isTTY) return readPiped(input);
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() }); // what is typed is echoed here
  const rl = readline.createInterface({ input, output: silent, terminal: true, historySize: 0 });
  try {
    const first = await ask(rl, output, "Naya password (nazar nahi aayega): ");
    if (first !== (await ask(rl, output, "Dobara likhein: "))) throw new BotError("PASSWORD_MISMATCH", "Dono password alag hain. Kuch save nahi hua.");
    return first;
  } finally {
    rl.close();
  }
}
