import { missingCapabilities, type ModelRole } from '@open-agent/shared';

import type { ModelInfo } from './ports/model-catalog.ts';

export type ModelCheck = { ok: true; model: ModelInfo } | { ok: false; reason: 'model_not_found' | 'model_unsuitable' };

/** Whether the provider still offers the model, and it does what the role needs. */
export function checkModel(models: readonly ModelInfo[], role: ModelRole, modelId: string): ModelCheck {
  const model = models.find((candidate) => candidate.id === modelId);
  if (!model) return { ok: false, reason: 'model_not_found' };
  if (missingCapabilities(role, model.capabilities).length > 0) return { ok: false, reason: 'model_unsuitable' };
  return { ok: true, model };
}
