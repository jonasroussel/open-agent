import type { Knex } from 'knex';

/** The models the admin picks for one person; `null`: the general setting. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('users', (table) => {
    table.string('fast_model').nullable();
    table.string('reasoning_model').nullable();
  });
}

/** Raw: knex's `dropColumn` rebuilds the table, and dropping `users` deletes everyone's conversations by cascade. */
export async function down(knex: Knex): Promise<void> {
  await knex.raw('ALTER TABLE users DROP COLUMN fast_model');
  await knex.raw('ALTER TABLE users DROP COLUMN reasoning_model');
}
