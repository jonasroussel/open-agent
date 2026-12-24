import { PERSONAL_MODEL_ROLES, type ModelCapability, type PersonalModelRole } from '@open-agent/shared';

import type { UserRepository } from '../domain/user-repository.ts';
import type { User } from '../domain/user.ts';
import { checkModel, type ModelCheck } from './model-check.ts';
import type {
  ModelCatalog,
  ModelChoice,
  ModelDirectory,
  ModelInfo,
  ModelRole,
  Thinking,
} from './ports/model-catalog.ts';
import type { SecretBox } from './ports/secret-box.ts';
import type { Settings } from './settings.ts';

export type SetPersonalModelResult =
  | { ok: true; user: User }
  | { ok: false; reason: 'invalid_request' | 'not_found' }
  | Extract<ModelCheck, { ok: false }>;

const isPersonal = (role: unknown): role is PersonalModelRole =>
  PERSONAL_MODEL_ROLES.includes(role as PersonalModelRole);

/**
 * The model each role uses now: the one the admin picked for the user, else the general setting; paid by the user's
 * own key when they gave one.
 */
export class Models {
  readonly #catalog: ModelCatalog;
  readonly #settings: Settings;
  readonly #secrets: SecretBox;
  readonly #directory: ModelDirectory;
  readonly #users: UserRepository;

  constructor(
    catalog: ModelCatalog,
    settings: Settings,
    secrets: SecretBox,
    directory: ModelDirectory,
    users: UserRepository,
  ) {
    this.#catalog = catalog;
    this.#settings = settings;
    this.#secrets = secrets;
    this.#directory = directory;
    this.#users = users;
  }

  /** Throws `ModelUnavailableError` when neither the app nor the user has a key. */
  async choose(role: ModelRole, user: User): Promise<ModelChoice> {
    const models = await this.#list();
    const personal = isPersonal(role) ? user.models[role] : null;
    // Without the list nothing can be checked: the admin's choice is trusted.
    const usable = personal !== null && (!models || checkModel(models, role, personal).ok);
    return this.#choose(role, usable ? personal : this.#settings.modelId(role), user, models);
  }

  /** The model the admin picked for a comparison, answering `route` as the role's own model would. */
  async choosePicked(route: 'fast' | 'reasoning', modelId: string, user: User): Promise<ModelChoice> {
    return this.#choose(route, modelId, user, await this.#list());
  }

  /**
   * Checked like the general setting; throws when the provider's list cannot be reached. `null` goes back to the
   * general setting, without the list.
   */
  async setPersonal(userId: number, role: unknown, modelId: unknown): Promise<SetPersonalModelResult> {
    const id = typeof modelId === 'string' ? modelId.trim() : modelId;
    if (!isPersonal(role) || (id !== null && (typeof id !== 'string' || !id))) {
      return { ok: false, reason: 'invalid_request' };
    }
    const user = await this.#users.findById(userId);
    if (!user) return { ok: false, reason: 'not_found' };
    if (id !== null) {
      const checked = checkModel(await this.#directory.list(), role, id);
      if (!checked.ok) return checked;
    }
    await this.#users.setModel(user.id, role, id);
    return { ok: true, user: { ...user, models: { ...user.models, [role]: id } } };
  }

  /** Whether a comparison may pick it: answers use tools. Throws when the provider's list cannot be reached. */
  async comparable(modelId: string): Promise<boolean> {
    const model = (await this.#directory.list()).find((candidate) => candidate.id === modelId);
    return model?.capabilities.includes('tools') === true;
  }

  #choose(role: ModelRole, modelId: string, user: User, models: readonly ModelInfo[] | null): ModelChoice {
    const capabilities = models?.find((model) => model.id === modelId)?.capabilities ?? [];
    const choice = this.#catalog.choose(role, modelId, this.#ownKey(user), Models.#thinking(role, capabilities));
    return { ...choice, capabilities };
  }

  /**
   * The reasoning role thinks when the model can; the others answer without thinking, or as little as the model
   * allows when its thinking cannot be turned off (OpenRouter refuses the call otherwise). Unknown capabilities (the
   * provider's list cannot be reached): the reasoning role thinks, the fast one as little as allowed, since its default
   * model cannot turn thinking off, and the others not at all.
   */
  static #thinking(role: ModelRole, capabilities: readonly ModelCapability[]): Thinking {
    const known = capabilities.length > 0;
    if (role === 'reasoning' && (!known || capabilities.includes('reasoning'))) return 'medium';
    if (!known) return role === 'fast' ? 'low' : 'off';
    if (!capabilities.includes('thinking_off')) return 'low';
    return 'off';
  }

  /** `null` when the provider's list cannot be reached. */
  async #list(): Promise<readonly ModelInfo[] | null> {
    try {
      return await this.#directory.list();
    } catch (error) {
      console.error('Listing the models failed:', error);
      return null;
    }
  }

  #ownKey(user: User): string | null {
    return user.ownKey ? this.#secrets.open(user.ownKey.sealed) : null;
  }
}
