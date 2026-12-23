import { listChannels, updateChannel } from "../data/discord-channels.js";

export const routes = [
  { method: "GET", path: "/api/discord-channels", role: "owner", numbers: [], booleans: [], lists: [], handler: listChannels },
  { method: "PATCH", path: "/api/discord-channels/:id", role: "owner", numbers: [], booleans: [], lists: [], handler: updateChannel },
];
