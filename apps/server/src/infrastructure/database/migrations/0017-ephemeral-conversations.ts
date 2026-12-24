import type { Knex } from 'knex';

/** A conversation outside the history: deleted when its page is left, or a day later at the latest. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('conversations', (table) => {
    table.boolean('ephemeral').notNullable().defaultTo(false);
  });
}

/** Raw: knex's `dropColumn` rebuilds the table, and dropping `conversations` deletes every message by cascade. */
export async function down(knex: Knex): Promise<void> {
  await knex.raw('ALTER TABLE conversations DROP COLUMN ephemeral');
}
