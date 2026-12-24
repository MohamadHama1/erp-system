// The framework every module that stores personal data plugs into (SPEC-privacy §4, T28). Each
// registers one handler: which tables it owns, how it exports them, and what deleting a person or
// the whole company does to them. A test checks that every table belongs to exactly one handler,
// so a new module's table can't be forgotten.
// - `noticeSections` names the module's parts of the staff notice (§8.2, T29).
// What a module deletes when its time is over is a step of the daily job (src/server/jobs/retention.ts).
import type { MySqlTable } from 'drizzle-orm/mysql-core';
import type { Outcome } from '../../../shared/privacy/api.ts';
import type { NoticeSectionId } from '../../../shared/privacy/notice.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { CsvValue } from './csv.ts';

export type { Outcome };

export type ExportLanguage = 'en' | 'sv' | 'de' | 'ar';

/** What a file in an export holds, for the README: in every language, so the Owner's is there. */
export type Described = Readonly<Record<ExportLanguage, string>>;

/** Who an export or a deletion is about: a member, or one of the company's customers (T32). */
export type Subject =
  | { readonly kind: 'member'; readonly userId: string }
  | { readonly kind: 'customer'; readonly customerId: string };

/** The company an export or deletion belongs to: its row in `companies`, which identity owns. */
export interface CompanyInfo {
  readonly id: string;
  readonly name: string;
  readonly workspace: string;
  readonly country: 'SE' | 'DE';
}

export interface ExportContext {
  /** The company's scope (TEN-1): everything an export reads comes from one company. */
  readonly scope: CompanyScope;
  readonly company: CompanyInfo;
  readonly now: Date;
}

/** Where a handler writes its files. Paths are ours, like `identity/members.csv`. */
export interface ExportOut {
  json(path: string, value: unknown, about: Described): Promise<void>;
  /** Formulas are defused and the file starts with a byte-order mark (csv.ts). */
  csv(
    path: string,
    header: readonly string[],
    rows: readonly (readonly CsvValue[])[],
    about: Described,
  ): Promise<void>;
  file(path: string, data: Buffer, about: Described): Promise<void>;
  /**
   * A folder with any number of files that are all alike: the README has one line for it. The
   * function it gives adds one, and says where it is.
   */
  folder(path: string, about: Described): (name: string, data: Buffer) => Promise<string>;
}

export interface ErasureContext {
  /** The company's scope, on the deletion's one transaction. */
  readonly scope: CompanyScope;
  readonly companyId: string;
  readonly now: Date;
  /** Work for after the commit, such as deleting files: a rolled-back deletion leaves them. */
  afterCommit(task: () => Promise<void>): void;
}

export interface PersonalDataHandler {
  readonly module: string;
  /** Every table the module owns. */
  readonly tables: readonly MySqlTable[];
  /** Its parts of the staff privacy notice: what it keeps about staff (§8.2). */
  readonly noticeSections: readonly NoticeSectionId[];
  /** Its files for the whole company's export. */
  exportCompany(ctx: ExportContext, out: ExportOut): Promise<void>;
  /** Its files for one person's export. */
  exportPerson(ctx: ExportContext, subject: Subject, out: ExportOut): Promise<void>;
  /** What erasePerson would do now, without doing it. Tables with nothing of theirs are left out. */
  describeErasure(ctx: ExportContext, subject: Subject): Promise<Outcome[]>;
  /** Erases the person, inside the deletion's transaction, and says what it did. */
  erasePerson(ctx: ErasureContext, subject: Subject): Promise<Outcome[]>;
  /** Removes all of the company's rows, inside the company deletion's transaction. */
  eraseCompany(ctx: ErasureContext): Promise<void>;
}

/** The company was deleted meanwhile, by another Owner at the same moment: nothing is left. */
export class CompanyGoneError extends Error {
  constructor() {
    super('the company was deleted meanwhile');
    this.name = 'CompanyGoneError';
  }
}

/**
 * Runs `work` in one database transaction with the company's row locked, then the afterCommit
 * tasks. Identity provides it: only identity reaches the tables without company_id, and its own
 * handler works on the same transaction. A task that fails after the commit doesn't undo the
 * deletion: its error comes back in `leftovers`, for the log, and the daily orphan sweep (T30)
 * removes what's left. `work` can run more than once, when someone else changes a row it reads at
 * the same moment, so all it does goes through its context.
 */
export type ErasureTransaction = <R>(
  companyId: string,
  now: Date,
  work: (ctx: ErasureContext) => Promise<R>,
) => Promise<{ result: R; leftovers: unknown[] }>;
