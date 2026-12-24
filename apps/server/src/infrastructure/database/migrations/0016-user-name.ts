import type { Knex } from 'knex';

/** The name the admin gives someone; `null`: the start of their email names them. */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('users', (table) => {
    table.string('name').nullable();
  });
}

/** Raw: knex's `dropColumn` rebuilds the table, and dropping `users` deletes everyone's conversations by cascade. */
export async function down(knex: Knex): Promise<void> {
  await knex.raw('ALTER TABLE users DROP COLUMN name');
}
