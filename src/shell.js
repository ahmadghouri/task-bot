// Small shell reader for the guard: splits a command line into simple commands.
// Text inside quotes and heredocs is data, so it is not mistaken for commands.

function takeHeredocs(src) {
  const bodies = [];
  let text = src.replace(/<<-?[ \t]*(["']?)(\w+)\1([^\n]*)\n([\s\S]*?)(?:\n[ \t]*\2(?=\s|$)|$)/g, (_, _q, _w, rest, body) => {
    bodies.push(body);
    return rest + "\n";
  });
  text = text.replace(/@(['"])\r?\n[\s\S]*?\n\1@/g, " HERESTRING ");
  return { text, bodies };
}

// -> { commands: [{ words, writes }], bodies }. `writes` = files that > or >> would write.
export function parse(src, powershell = false) {
  const { text, bodies } = takeHeredocs(src);
  const commands = [];
  const esc = powershell ? "`" : "\\";
  let words = [], writes = [], word = null, toFile = false;

  const endWord = () => {
    if (word === null) return;
    if (toFile) writes.push(word);
    else words.push(word);
    word = null;
    toFile = false;
  };
  const endCommand = () => {
    endWord();
    toFile = false;
    if (words.length || writes.length) commands.push({ words, writes });
    words = [];
    writes = [];
  };
  const nested = (from) => {
    let depth = 1, i = from;
    for (; i < text.length && depth; i++) depth += text[i] === "(" ? 1 : text[i] === ")" ? -1 : 0;
    commands.push(...parse(text.slice(from, depth ? i : i - 1), powershell).commands);
    return i - 1;
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i], next = text[i + 1];
    if (c === "'") {
      const end = text.indexOf("'", i + 1);
      word = (word ?? "") + text.slice(i + 1, end < 0 ? undefined : end);
      i = end < 0 ? text.length : end;
    } else if (c === '"') {
      word ??= "";
      for (i++; i < text.length && text[i] !== '"'; i++) {
        if (text[i] === esc && i + 1 < text.length && (powershell || '"\\$`\n'.includes(text[i + 1]))) word += text[++i];
        else if (text[i] === "$" && text[i + 1] === "(") { i = nested(i + 2); word += "$()"; }
        else word += text[i];
      }
    } else if (c === esc && next !== undefined) {
      i++;
      if (next !== "\n" && next !== "\r") word = (word ?? "") + next;
    } else if (c === "$" && next === "(") {
      i = nested(i + 2);
      word = (word ?? "") + "$()";
    } else if (c === "`" && !powershell) {
      const end = text.indexOf("`", i + 1);
      commands.push(...parse(text.slice(i + 1, end < 0 ? undefined : end)).commands);
      i = end < 0 ? text.length : end;
      word = (word ?? "") + "$()";
    } else if (c === "#" && word === null) {
      while (i + 1 < text.length && text[i + 1] !== "\n") i++;
    } else if (c === ">") {
      if (/^[\d*]$/.test(word ?? "")) word = null; // 2> file
      endWord();
      if (next === ">" || next === "|") i++;
      if (text[i + 1] === "&") {
        i++;
        while (/[\d-]/.test(text[i + 1] ?? "")) i++; // 2>&1
      } else toFile = true;
    } else if (c === "&" && next === ">") {
      endWord(); // &> file: the ">" is handled next
    } else if (";|\n&(){}".includes(c) && !(word !== null && "{}".includes(c))) {
      endCommand();
    } else if (/\s/.test(c)) endWord();
    else word = (word ?? "") + c;
  }
  endCommand();
  return { commands, bodies };
}
