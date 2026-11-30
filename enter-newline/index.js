/**
 * Host half of the Enter-newline bundle.
 *
 * The behavior lives entirely in the Client module: it rewrites a plain Enter
 * keydown inside the chat composer into a line break, so nothing is registered
 * on the Host side.
 */
export function apply() {}
