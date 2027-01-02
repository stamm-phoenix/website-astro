import type { Load, Section } from './model';

/** Show the returned preview once. Later visits use its read-only loader, never the original action. */
export function actionPage(result: Section): Load {
  let first = true;
  return async () => {
    if (!first && result.reload) return result.reload();
    first = false;
    return result;
  };
}
