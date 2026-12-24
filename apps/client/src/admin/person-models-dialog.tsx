import {
  API_ROUTES,
  apiPath,
  PERSONAL_MODEL_ROLES,
  type AdminUserDto,
  type ModelInfoDto,
  type PersonalModelRole,
  type UpdateUserModelBody,
} from '@open-agent/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AlertMessage } from '@/components/alert-message.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { api, type ApiErrorCode } from '@/lib/api.ts';

import { adminSettingsQuery } from './admin-settings-query.ts';
import { ModelList, price, suitsRole } from './model-list.tsx';

/**
 * The general setting answers instead of a choice that OpenRouter no longer has or that no longer suits the role.
 * Without OpenRouter's list (`models` undefined), nothing can be checked.
 */
export function isChoiceUnavailable(user: AdminUserDto, role: PersonalModelRole, models: ModelInfoDto[] | undefined) {
  const modelId = user.models[role];
  if (modelId === null || !models) return false;
  const info = models.find((model) => model.id === modelId);
  return !info || !suitsRole(role, info);
}

/** The models the admin picks for one person, instead of the general setting. */
export function PersonModelsDialog({
  user,
  models,
  onClose,
}: {
  user: AdminUserDto | null;
  models: ModelInfoDto[] | undefined;
  onClose: () => void;
}) {
  return (
    <Dialog open={user !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className='max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl'>
        {user && <PersonModels user={user} models={models} />}
      </DialogContent>
    </Dialog>
  );
}

function PersonModels({ user, models }: { user: AdminUserDto; models: ModelInfoDto[] | undefined }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const settings = useQuery(adminSettingsQuery);
  const [picking, setPicking] = useState<PersonalModelRole | null>(null);
  const [error, setError] = useState<ApiErrorCode | null>(null);
  const [saving, setSaving] = useState(false);

  function show(role: PersonalModelRole | null) {
    setError(null);
    setPicking(role);
  }

  async function save(role: PersonalModelRole, modelId: string | null) {
    setSaving(true);
    setError(null);
    const result = await api(apiPath(API_ROUTES.adminUserModel, { userId: user.id, role }), {
      method: 'PUT',
      body: { modelId } satisfies UpdateUserModelBody,
    });
    if (result.ok) {
      await queryClient.invalidateQueries({ queryKey: [API_ROUTES.adminUsers] });
      setPicking(null);
    } else {
      setError(result.error);
    }
    setSaving(false);
  }

  return (
    <>
      <DialogHeader className='min-w-0'>
        <DialogTitle className='pr-8 leading-snug break-words'>
          {t('admin.modelsTitle', { email: user.email })}
        </DialogTitle>
        <DialogDescription>
          {picking ? t(`settings.requirement.${picking}`) : t('admin.modelsDescription')}
        </DialogDescription>
        {!picking && user.ownKey && <p>{t('admin.modelsOwnKey')}</p>}
      </DialogHeader>
      {picking ? (
        <>
          <div className='flex min-w-0 flex-wrap items-center gap-2'>
            <Button variant='outline' size='lg' disabled={saving} onClick={() => show(null)}>
              <ArrowLeft />
              {t('admin.backToModels')}
            </Button>
            <span className='font-medium'>{t('settings.pickTitle', { role: t(`settings.role.${picking}`) })}</span>
          </div>
          <ModelList
            suitable={(model) => suitsRole(picking, model)}
            current={user.models[picking]}
            disabled={saving}
            onChoose={(id) => void save(picking, id)}
          >
            {error && <AlertMessage text={t(`errors.${error}`)} />}
          </ModelList>
        </>
      ) : (
        <>
          {settings.isError && <AlertMessage text={t('errors.network')} />}
          {error && <AlertMessage text={t(`errors.${error}`)} />}
          <ul className='min-w-0 divide-y rounded-lg border'>
            {PERSONAL_MODEL_ROLES.map((role) => {
              const choice = user.models[role];
              const shownId = choice ?? settings.data?.models[role];
              const info = models?.find((model) => model.id === shownId);
              return (
                <li key={role} className='grid gap-2 px-4 py-3'>
                  <span className='font-medium'>{t(`settings.role.${role}`)}</span>
                  {choice === null && <span className='text-muted-foreground'>{t('admin.followsGeneral')}</span>}
                  <span className='truncate font-mono text-xs'>{shownId}</span>
                  {info && <span className='text-muted-foreground text-xs'>{price(info)}</span>}
                  {isChoiceUnavailable(user, role, models) && <AlertMessage text={t('admin.modelGone')} />}
                  <div className='flex flex-wrap gap-2'>
                    <Button variant='outline' size='lg' disabled={saving} onClick={() => show(role)}>
                      {t('settings.change')}
                    </Button>
                    {choice !== null && (
                      <Button variant='ghost' size='lg' disabled={saving} onClick={() => void save(role, null)}>
                        <RotateCcw />
                        {t('admin.backToGeneral')}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </>
  );
}
