import { getMention, updateMention } from "../data/discord-mention.js";

export const routes = [
  { method: "GET", path: "/api/discord-mention", role: "owner", numbers: [], booleans: [], lists: [], handler: getMention },
  { method: "PATCH", path: "/api/discord-mention", role: "owner", numbers: [], booleans: [], lists: [], handler: updateMention },
];
