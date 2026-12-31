import { inspect } from 'node:util';

const MASK = '[redacted]';

/**
 * The visitor's key, wrapped so it cannot leak by accident: JSON.stringify, String(), template
 * literals and util.inspect (console, loggers) all print "[redacted]". Only reveal() returns it,
 * and only adapters call reveal(), to put it in a request header.
 */
export class SecretKey {
  readonly #value: string;

  constructor(value: string) {
    this.#value = value;
  }

  reveal(): string {
    return this.#value;
  }

  toJSON(): string {
    return MASK;
  }

  toString(): string {
    return MASK;
  }

  [inspect.custom](): string {
    return MASK;
  }
}
