import type { ModuleRef } from "@nestjs/core";

/** What a session starts with: names bound in the REPL, each to its value. */
export type ReplScope = Record<string, unknown>;

/** Adds to every session; runs once the application is up, so it may resolve providers through `modules`. */
export type ReplContextFactory = (
	modules: ModuleRef,
) => ReplScope | Promise<ReplScope>;

export interface ReplOptions {
	/** Bound beside Nest's names, which keep theirs; among the factories, a later one wins. */
	context?: ReplContextFactory[];
	/** The prompt; `<name>› ` when left out. */
	prompt?: string;
	/**
	 * Where the history is kept between sessions: `~/.<name>_repl_history` when
	 * left out, none with `false`. `--history=<file>` overrides it for one run.
	 */
	history?: string | false;
}
