/**
 * Client-namespace projection of the persistent-mode domain: a pure re-export
 * of the package's types outlet. Client code imports only the client namespace
 * (repo discipline), so `./client` serves the same single-source projection
 * content `./types` serves to host consumers, with zero duplication.
 *
 * @module @deepseek-ai/dsh-persistent-mode/client
 */

export type * from './types.ts'
