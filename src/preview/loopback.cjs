// Loaded into every Node process of a preview (NODE_OPTIONS). A server that names no address, as in app.listen(3000),
// would be open to the whole network; here it gets 127.0.0.1. It prevents accidents, it does not hold hostile code.
"use strict";
const net = require("node:net");

const LOCAL = "127.0.0.1";
const open = (host) => host === undefined || host === null || host === "" || /^(0\.0\.0\.0|::|\[::\]|::0|0:0:0:0:0:0:0:0)$/.test(host);
const isPort = (v) => typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v));
const listen = net.Server.prototype.listen;

net.Server.prototype.listen = function (...args) {
  const [first] = args;
  if (first && typeof first === "object") {
    if ((typeof first.port === "number" || isPort(first.port)) && open(first.host)) args[0] = { ...first, host: LOCAL };
  } else if (isPort(first)) {
    if (typeof args[1] !== "string") args.splice(1, args[1] === undefined || args[1] === null ? 1 : 0, LOCAL);
    else if (open(args[1])) args[1] = LOCAL;
  }
  return listen.apply(this, args);
};
