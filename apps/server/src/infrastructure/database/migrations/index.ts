import type { Knex } from 'knex';

import * as usersAndSessions from './0001-users-and-sessions.ts';
import * as conversations from './0002-conversations.ts';
import * as memory from './0003-memory.ts';
import * as messagesKeyPerConversation from './0004-messages-key-per-conversation.ts';
import * as userQuota from './0005-user-quota.ts';
import * as conversationIcon from './0006-conversation-icon.ts';
import * as libraryFiles from './0007-library-files.ts';
import * as artifacts from './0008-artifacts.ts';
import * as settings from './0009-settings.ts';
import * as messageSearch from './0010-message-search.ts';
import * as ownKey from './0011-own-key.ts';
import * as restoredVersions from './0012-restored-versions.ts';
import * as commands from './0013-commands.ts';
import * as commandOrder from './0014-command-order.ts';
import * as conversationMembers from './0015-conversation-members.ts';
import * as userName from './0016-user-name.ts';
import * as ephemeralConversations from './0017-ephemeral-conversations.ts';
import * as signInTries from './0018-sign-in-tries.ts';
import * as artifactVersionAuthor from './0019-artifact-version-author.ts';
import * as comparisons from './0020-comparisons.ts';
import * as a2uiQuestions from './0021-a2ui-questions.ts';
import * as userModels from './0022-user-models.ts';

/** Listed explicitly so migrations survive `bun build`. Append new ones at the end; never rename. */
const migrations: Record<string, Knex.Migration> = {
  '0001-users-and-sessions': usersAndSessions,
  '0002-conversations': conversations,
  '0003-memory': memory,
  '0004-messages-key-per-conversation': messagesKeyPerConversation,
  '0005-user-quota': userQuota,
  '0006-conversation-icon': conversationIcon,
  '0007-library-files': libraryFiles,
  '0008-artifacts': artifacts,
  '0009-settings': settings,
  '0010-message-search': messageSearch,
  '0011-own-key': ownKey,
  '0012-restored-versions': restoredVersions,
  '0013-commands': commands,
  '0014-command-order': commandOrder,
  '0015-conversation-members': conversationMembers,
  '0016-user-name': userName,
  '0017-ephemeral-conversations': ephemeralConversations,
  '0018-sign-in-tries': signInTries,
  '0019-artifact-version-author': artifactVersionAuthor,
  '0020-comparisons': comparisons,
  '0021-a2ui-questions': a2uiQuestions,
  '0022-user-models': userModels,
};

export const migrationSource: Knex.MigrationSource<string> = {
  getMigrations: async () => Object.keys(migrations),
  getMigrationName: (name) => name,
  getMigration: async (name) => migrations[name]!,
};
