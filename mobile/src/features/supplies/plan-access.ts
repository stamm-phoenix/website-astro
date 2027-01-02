import type { PlanungAnsicht } from 'api/lib/essen-planung-model';
import { essensplanungRequest } from '../../connection/api';
import type { Action, Load, Section } from '../model';

export const planPath = '/api/essensplanung/planung';

export function subpage(
  token: string,
  map: (view: PlanungAnsicht) => Section | Promise<Section>
): Load {
  const load: Load = async () => ({
    ...(await map(await essensplanungRequest<PlanungAnsicht>(planPath, token))),
    reload: load,
  });
  return load;
}

export function canEdit(view: PlanungAnsicht): boolean {
  return view.zugang !== 'lesen' && !view.wartung;
}

export function removePlanItem(
  token: string,
  path: string,
  etag: string,
  label: string,
  confirm: string,
  message: string
): Action {
  return {
    label,
    confirm,
    async run() {
      await essensplanungRequest(`${planPath}/${path}`, token, { method: 'DELETE', etag });
      return message;
    },
  };
}

export function planItemForm(
  token: string,
  path: string,
  label: string,
  fields: NonNullable<Action['fields']>,
  body: (values: Record<string, string>) => object,
  item?: { id: number; etag: string }
): Action {
  return {
    label,
    fields,
    async run(values) {
      const input = body(values);
      await essensplanungRequest(`${planPath}/${path}${item ? `/${item.id}` : ''}`, token, {
        method: item ? 'PATCH' : 'POST',
        body: item ? { ...input, etag: item.etag } : input,
      });
      return 'Gespeichert.';
    },
  };
}
