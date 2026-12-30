import { homedir } from "node:os";
import { join } from "node:path";
import type { REPLServer } from "node:repl";
// biome-ignore lint/style/useImportType: Dependency injection
import { ModuleRef } from "@nestjs/core";
import { Command } from "../command/command.decorator.js";
import { ConsoleCommand } from "../command/console-command.js";
// biome-ignore lint/style/useImportType: Dependency injection
import { ConsoleKernel } from "../kernel/console-kernel.js";
import type {
	ReplContextFactory,
	ReplOptions,
	ReplScope,
} from "../repl/repl.options.js";

/**
 * Nest's own REPL over the application the console already runs, like
 * Artisan's tinker:
 *
 *     › await get(UsersService).findByEmail("someone@example.com")
 *
 * `repl()` of @nestjs/core would boot a second application, so the session is
 * built from its parts instead: the context (every module and provider bound
 * by name; get, $, resolve, select, debug, methods, help) and the `.help`
 * command. What the console adds is the history kept between sessions, the
 * application's own bindings and a warning in production.
 */
@Command({
	signature:
		"repl {--history= : The file the history is kept in, for this run}",
	description: "Open an interactive console with the application loaded",
	aliases: ["tinker"],
})
export class ReplCommand extends ConsoleCommand {
	public constructor(
		private readonly modules: ModuleRef,
		private readonly kernel: ConsoleKernel,
	) {
		super();
	}

	public async handle(): Promise<void> {
		const options = this.kernel.consoleOptions;
		const settings = options.repl ?? {};
		const context = await this.contextOf(settings.context ?? []);

		// Loaded here so that an application never pays for the REPL unless it opens one.
		const [
			{ start },
			{ ReplContext },
			{ assignToObject },
			{ defineDefaultCommandsOnRepl },
		] = await Promise.all([
			import("node:repl"),
			import("@nestjs/core/repl/repl-context.js"),
			import("@nestjs/core/repl/assign-to-object.util.js"),
			import("@nestjs/core/repl/repl-native-commands.js"),
		]);

		const nest: ReplScope = new ReplContext(this.kernel.app).globalScope;
		const own = this.ownBindings(context, nest);
		if (options.isProduction?.()) {
			this.alert("Production: what runs here changes live data.");
		}
		this.introduce(Object.keys(own));

		const server = start({
			prompt: settings.prompt ?? `${options.name}› `,
			useGlobal: false,
			preview: true,
			ignoreUndefined: true,
		});
		assignToObject(server.context, nest);
		Object.assign(server.context, own);
		defineDefaultCommandsOnRepl(server);
		this.keepHistory(server, this.historyFile(options.name, settings));
		await new Promise<void>((resolve) => server.on("exit", resolve));
	}

	private async contextOf(
		factories: readonly ReplContextFactory[],
	): Promise<ReplScope> {
		const context: ReplScope = {};
		for (const factory of factories) {
			Object.assign(context, await factory(this.modules));
		}
		return context;
	}

	/** Nest binds its names as read-only, so a name it already took keeps Nest's meaning. */
	private ownBindings(context: ReplScope, nest: ReplScope): ReplScope {
		const own: ReplScope = {};
		const taken: string[] = [];
		for (const [name, value] of Object.entries(context)) {
			if (name in nest) taken.push(name);
			else own[name] = value;
		}
		if (taken.length > 0) {
			this.warn(`Already bound by Nest, left as they are: ${taken.join(", ")}`);
		}
		return own;
	}

	/** The application's helpers by name; its classes, like Nest's, are too many to list. */
	private introduce(names: readonly string[]): void {
		this.comment("help() lists Nest's helpers; .exit or Ctrl+D leaves.");
		const helpers = names.filter((name) => !/^[A-Z]/.test(name));
		if (helpers.length > 0) {
			this.comment(`From the application: ${helpers.join(", ")}`);
		}
	}

	private historyFile(name: string, settings: ReplOptions): string | null {
		const given = this.option("history");
		if (typeof given === "string" && given) return given;
		if (settings.history === false) return null;
		return settings.history ?? join(homedir(), `.${name}_repl_history`);
	}

	private keepHistory(server: REPLServer, file: string | null): void {
		if (!file) return;
		server.setupHistory(file, (error) => {
			if (error) this.warn(`The history is not kept: ${error.message}`);
		});
	}
}
