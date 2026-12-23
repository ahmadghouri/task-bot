// Expected failures: `code` is stable for agents, `message` tells the user what to do.
export class BotError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
