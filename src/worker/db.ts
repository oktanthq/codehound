import postgres, { type Sql } from "postgres";

export function createWorkerSql(connectionString: string): Sql {
  return postgres(connectionString, {
    max: 2,
    prepare: false,
    idle_timeout: 20,
    connect_timeout: 15,
    onnotice: () => undefined,
  });
}
