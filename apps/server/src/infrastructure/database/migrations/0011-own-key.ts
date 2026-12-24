import type { Knex } from 'knex';

/** A user's own OpenRouter key, encrypted; the calls it pays for no longer count against their quota. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('users', (table) => {
    table.text('own_key_sealed').nullable();
    table.string('own_key_added_at').nullable();
  });
  await knex.schema.alterTable('usage_events', (table) => {
    table.boolean('paid_by_user').notNullable().defaultTo(false);
  });
}

/** Raw: knex's `dropColumn` rebuilds the table, and dropping `users` deletes everyone's conversations by cascade. */
export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('usage_events', (table) => {
    table.dropColumn('paid_by_user');
  });
  await knex.raw('ALTER TABLE users DROP COLUMN own_key_added_at');
  await knex.raw('ALTER TABLE users DROP COLUMN own_key_sealed');
}
