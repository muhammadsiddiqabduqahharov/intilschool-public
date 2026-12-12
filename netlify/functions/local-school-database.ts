import type postgres from 'postgres'

type Sql = ReturnType<typeof postgres>

/** NetlifyDB has one backend session and ignores startup search_path.
 * Bind every operation to SET LOCAL inside the same serialized transaction.
 * The serial database proxy keeps this transaction together across workers.
 */
export function localSchoolDatabase(sql: Sql, schema: string, hideJunior = false): Sql {
  const begin: Sql['begin'] = ((...args: unknown[]) => {
    const callback = args.at(-1) as (tx: postgres.TransactionSql) => unknown
    const run = async (tx: postgres.TransactionSql) => {
      await tx`SELECT set_config('search_path', ${`${schema},pg_catalog`}, true), set_config('intil.hide_junior', ${hideJunior ? 'on' : ''}, true)`
      return callback(tx)
    }
    return typeof args[0] === 'string' ? sql.begin(args[0], run) : sql.begin(run)
  }) as Sql['begin']
  function lazy(query: object, run: () => PromiseLike<unknown>) {
    let result: Promise<unknown> | undefined
    return new Proxy(query, {
      get(target, key, receiver) {
        if (key === 'then' || key === 'catch' || key === 'finally') {
          return (...args: unknown[]) => {
            result ??= Promise.resolve(run())
            return Reflect.apply(result[key], result, args)
          }
        }
        return Reflect.get(target, key, receiver)
      },
    })
  }
  return new Proxy(sql, {
    apply(target, thisArg, args) {
      // sql(object), sql(array) and sql(identifier) are query fragments.
      if (!Array.isArray(args[0]) || !('raw' in args[0])) return Reflect.apply(target, thisArg, args)
      return lazy({}, () => begin(tx => Reflect.apply(tx, tx, args)))
    },
    get(target, key, receiver) {
      if (key === 'begin') return begin
      if (key === 'unsafe') return (...args: Parameters<Sql['unsafe']>) => lazy({}, () => begin(tx => tx.unsafe(...args)))
      return Reflect.get(target, key, receiver)
    },
  })
}
