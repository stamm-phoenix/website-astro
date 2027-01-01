import { events } from './events';
import { money } from './money';
import { office } from './office';
import { people } from './people';
import { supplies } from './supplies';
import type { Modules } from './model';

export function modules(userId: string, login: string): Modules {
  return {
    ...events(userId), ...money(userId), ...office(userId, login),
    ...people(userId), ...supplies(userId),
  };
}
