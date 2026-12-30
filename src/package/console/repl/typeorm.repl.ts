import type { ModuleRef } from "@nestjs/core";
import { dataSourceToken } from "../mutex/peers.js";
import type { ReplContextFactory, ReplScope } from "./repl.options.js";

/** The parts of a TypeORM DataSource the REPL uses, typed here so typeorm stays an optional peer. */
export interface ReplDataSource {
	readonly entityMetadatas: readonly { readonly target: unknown }[];
	readonly manager: unknown;
	query(sql: string, parameters?: unknown[]): Promise<unknown>;
	getRepository(target: unknown): unknown;
	transaction<T>(work: (manager: unknown) => Promise<T>): Promise<T>;
	createQueryRunner(): ReplQueryRunner;
}

export interface ReplQueryRunner {
	readonly manager: unknown;
	connect(): Promise<unknown>;
	startTransaction(): Promise<void>;
	rollbackTransaction(): Promise<void>;
	release(): Promise<void>;
}

export interface TypeOrmReplOptions {
	/** The named data source of `TypeOrmModule.forRoot({ name })`; the default one when left out. */
	dataSource?: string;
}

/** Runs `work` in a transaction that is always rolled back: to try a write and see what it would do. */
async function dryRun<T>(
	dataSource: ReplDataSource,
	work: (manager: unknown) => Promise<T>,
): Promise<T> {
	const runner = dataSource.createQueryRunner();
	await runner.connect();
	try {
		await runner.startTransaction();
		try {
			return await work(runner.manager);
		} finally {
			await runner.rollbackTransaction();
		}
	} finally {
		await runner.release();
	}
}

function entityScope(dataSource: ReplDataSource): ReplScope {
	const scope: ReplScope = {};
	for (const { target } of dataSource.entityMetadatas) {
		if (typeof target === "function" && target.name)
			scope[target.name] = target;
	}
	return scope;
}

/**
 * `forRoot({ repl: { context: [typeOrmRepl()] } })`: the database in the REPL.
 *
 *     › await sql("SELECT count(*) FROM users")
 *     › await repo(UserEntity).findOneBy({ email: "someone@example.com" })
 *     › await dry((em) => get(UsersService).remove(id, em))
 *
 * Every entity is bound by its class name.
 */
export function typeOrmRepl(
	options: TypeOrmReplOptions = {},
): ReplContextFactory {
	return (modules: ModuleRef): ReplScope => {
		const dataSource = modules.get<ReplDataSource>(
			dataSourceToken(options.dataSource, "typeOrmRepl()"),
			{ strict: false },
		);
		return {
			...entityScope(dataSource),
			db: dataSource,
			em: dataSource.manager,
			sql: (text: string, ...parameters: unknown[]) =>
				dataSource.query(text, parameters),
			repo: (target: unknown) => dataSource.getRepository(target),
			tx: <T>(work: (manager: unknown) => Promise<T>) =>
				dataSource.transaction(work),
			dry: <T>(work: (manager: unknown) => Promise<T>) =>
				dryRun(dataSource, work),
		};
	};
}
