import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('users', (table) => {
    /** In USD per calendar month; `null`: the default quota. Admins have none. */
    table.float('monthly_quota_usd').nullable();
  });
}

/** Raw: knex's `dropColumn` rebuilds the table, and dropping `users` deletes everyone's conversations by cascade. */
export async function down(knex: Knex): Promise<void> {
  await knex.raw('ALTER TABLE users DROP COLUMN monthly_quota_usd');
}
