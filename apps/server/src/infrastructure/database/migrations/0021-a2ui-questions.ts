import type { A2uiComponent, AskInput, AskOutput, JsonValue } from '@open-agent/shared';
import type { Knex } from 'knex';

type Row = { conversation_id: string; id: string; content: string; locale: string };
type StoredPart = { type: string; input?: unknown; output?: unknown; [key: string]: unknown };
type StoredMessage = { parts: StoredPart[] };
/** As the app saved them, with the types `AskUserInput` and `AskUserOutput` had. */
type OldQuestionPart = StoredPart & {
  input?: { question: string; options: string[] };
  output?: { answer: string | null };
};
type Locale = 'fr' | 'en';

// Copied from the domain as it was when this migration was written, so later changes never alter what it writes.
const QUESTION_SEND_EVENT = 'send';

const LABELS: Record<Locale, { send: string; other: string }> = {
  fr: { send: 'Envoyer', other: 'Une autre réponse…' },
  en: { send: 'Send', other: 'Another answer…' },
};

function questionSurface(question: string, options: readonly string[], locale: Locale): AskInput {
  const answer = { '@path': '/answer' };
  const components: A2uiComponent[] = [
    {
      id: 'root',
      component: 'Column',
      children: ['question', ...(options.length > 0 ? ['options'] : []), 'other', 'send'],
    },
    { id: 'question', component: 'Text', text: question },
    ...(options.length > 0
      ? [
          {
            id: 'options',
            component: 'ChoiceChips' as const,
            options: options.map((option) => ({ value: option, label: option })),
            value: answer,
          },
        ]
      : []),
    { id: 'other', component: 'TextField', placeholder: LABELS[locale].other, value: answer },
    {
      id: 'send',
      component: 'Button',
      label: LABELS[locale].send,
      variant: 'primary',
      action: { event: { name: QUESTION_SEND_EVENT, context: { answer } } },
    },
  ];
  return { components, dataModel: { answer: '' } };
}

function questionTextOf(input: AskInput): string {
  return input.components
    .flatMap((component) => (component.component === 'Text' ? [component.text] : []))
    .join(' ')
    .trim();
}

function describe(value: JsonValue): string {
  if (value === null) return '';
  if (Array.isArray(value)) return value.map(describe).filter(Boolean).join(', ');
  if (typeof value === 'object') {
    return Object.entries(value)
      .flatMap(([key, item]) => {
        if (item === true) return [key];
        const text = item === false ? '' : describe(item);
        return text ? [`${key} : ${text}`] : [];
      })
      .join(', ');
  }
  return String(value).trim();
}

function answerTextOf(input: AskInput, output: AskOutput): string | null {
  const { action } = output;
  if (!action) return null;
  const values = Object.values(action.context).map(describe).filter(Boolean);
  if (values.length > 0) return values.join(', ');
  const button = input.components.find(
    (component) => component.component === 'Button' && component.action?.event.name === action.name,
  );
  return button?.component === 'Button' ? button.label : action.name;
}

/** A saved input the surface can be built from: one still streaming, or refused by its schema, may be anything. */
function isOldQuestion(input: unknown): input is { question: string; options: string[] } {
  if (typeof input !== 'object' || input === null) return false;
  const { question, options } = input as Record<string, unknown>;
  return (
    typeof question === 'string' && Array.isArray(options) && options.every((option) => typeof option === 'string')
  );
}

const rowsHolding = (knex: Knex, type: string): Promise<Row[]> =>
  knex('messages')
    .join('conversations', 'conversations.id', 'messages.conversation_id')
    .join('users', 'users.id', 'conversations.user_id')
    .where('messages.content', 'like', `%"${type}"%`)
    .select('messages.conversation_id', 'messages.id', 'messages.content', 'users.locale');

async function rewrite(knex: Knex, type: string, change: (part: StoredPart, row: Row) => StoredPart): Promise<void> {
  for (const row of await rowsHolding(knex, type)) {
    const message = JSON.parse(row.content) as StoredMessage;
    const parts = message.parts.map((part) => (part.type === type ? change(part, row) : part));
    await knex('messages')
      .where({ conversation_id: row.conversation_id, id: row.id })
      .update({ content: JSON.stringify({ ...message, parts }) });
  }
}

/**
 * Questions became generative UI: every `ask_user` part (`{ question, options }`, answered `{ answer }`) is rewritten as
 * the `ask` surface the pre-analysis now writes, answered with the same words, so only one way of drawing them remains.
 * A part whose input is no such question only changes type.
 */
export async function up(knex: Knex): Promise<void> {
  await rewrite(knex, 'tool-ask_user', (part, row) => {
    const old = part as OldQuestionPart;
    if (old.input !== undefined && !isOldQuestion(old.input)) return { ...part, type: 'tool-ask' };
    const locale: Locale = row.locale === 'en' || row.locale === 'fr' ? row.locale : 'fr';
    const changed: StoredPart = {
      ...part,
      type: 'tool-ask',
      input: old.input && questionSurface(old.input.question, old.input.options, locale),
    };
    if (old.output) {
      const { answer } = old.output;
      changed.output = {
        action: answer === null ? null : { name: QUESTION_SEND_EVENT, context: { answer } },
      } satisfies AskOutput;
    }
    return changed;
  });
}

export async function down(knex: Knex): Promise<void> {
  await rewrite(knex, 'tool-ask', (part) => {
    // A question still streaming or refused by its schema holds no surface: as in `up`, only its type changes.
    if (!Array.isArray((part.input as { components?: unknown } | undefined)?.components)) {
      return { ...part, type: 'tool-ask_user' };
    }
    const input = part.input as AskInput;
    const chips = input.components.find((component) => component.component === 'ChoiceChips');
    const changed: StoredPart = {
      ...part,
      type: 'tool-ask_user',
      input: {
        question: questionTextOf(input),
        options: chips?.component === 'ChoiceChips' ? chips.options.map((option) => option.label) : [],
      },
    };
    if (part.output !== undefined) changed.output = { answer: answerTextOf(input, part.output as AskOutput) };
    return changed;
  });
}
