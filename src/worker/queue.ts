import type { Sql } from "postgres";

export type QueueMessage = {
  msgId: number;
  readCt: number;
  enqueuedAt: Date;
  vt: Date;
  message: unknown;
};

export type AnalysisQueue = {
  read: (visibilityTimeoutSeconds: number, qty?: number) => Promise<QueueMessage[]>;
  delete: (msgId: number) => Promise<boolean>;
  setVt: (msgId: number, visibilityTimeoutSeconds: number) => Promise<void>;
};

type PgmqRow = {
  msg_id: number | string | bigint;
  read_ct: number | string;
  enqueued_at: Date | string;
  vt: Date | string;
  message: unknown;
};

function asNumber(value: number | string | bigint): number {
  if (typeof value === "number") {
    return value;
  }
  return Number(value);
}

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

export class PostgresPgmqQueue implements AnalysisQueue {
  constructor(
    private readonly sql: Sql,
    private readonly queueName: string,
  ) {}

  async read(visibilityTimeoutSeconds: number, qty = 1): Promise<QueueMessage[]> {
    const rows = await this.sql<PgmqRow[]>`
      SELECT msg_id, read_ct, enqueued_at, vt, message
      FROM pgmq.read(${this.queueName}::text, ${visibilityTimeoutSeconds}::int, ${qty}::int)
    `;
    return rows.map((row) => ({
      msgId: asNumber(row.msg_id),
      readCt: asNumber(row.read_ct),
      enqueuedAt: asDate(row.enqueued_at),
      vt: asDate(row.vt),
      message: row.message,
    }));
  }

  async delete(msgId: number): Promise<boolean> {
    const rows = await this.sql<{ pgmq_delete: boolean }[]>`
      SELECT pgmq.delete(${this.queueName}::text, ${msgId}::bigint) AS pgmq_delete
    `;
    return rows[0]?.pgmq_delete === true;
  }

  async setVt(msgId: number, visibilityTimeoutSeconds: number): Promise<void> {
    await this.sql`
      SELECT pgmq.set_vt(${this.queueName}::text, ${msgId}::bigint, ${visibilityTimeoutSeconds}::int)
    `;
  }
}
