import { Linking } from 'nitro-links';
import { workspaceURL } from './catalog';

export async function openStaff(path?: string): Promise<void> {
  await Linking.openURL(workspaceURL(path));
}
