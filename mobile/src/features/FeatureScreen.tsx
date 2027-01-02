import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation';
import { View } from 'nitro-ui-renderer';
import { request } from '../connection/api';
import type { StackRoutes } from '../ui/routes';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAccount } from '../ui/account';
import { Copy, ErrorNotice } from '../ui/controls';
import { useDesign } from '../ui/design';
import { useTheme } from '../ui/theme';
import { hasScreen, loadScreen, modules, screens, type Screen } from './modules';
import { Workspace } from './Workspace';

function LoadedScreen({ slug, userId }: { slug: string; userId: string }): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  // Kept in an object because useState would call a component passed on its own.
  const [loaded, setLoaded] = useState<{ Screen?: Screen; failed?: boolean }>({ Screen: screens.get(slug) });
  const { Screen, failed } = loaded;
  useEffect(() => {
    if (Screen) return;
    let current = true;
    loadScreen(slug).then(
      (next) => { if (current) setLoaded({ Screen: next }); },
      () => { if (current) setLoaded({ failed: true }); },
    );
    return () => { current = false; };
  }, [slug, Screen]);
  if (Screen) return <Screen userId={userId} />;
  return (
    <View layout={{ flex: 1, paddingHorizontal: design.gutter, paddingTop: 20 }} style={{ background: theme.page }}>
      {failed ? <ErrorNotice message="Der Bereich konnte nicht geöffnet werden." /> : <Copy>Daten werden geladen …</Copy>}
    </View>
  );
}

export function FeatureScreen({ path, userId }: { path: string; userId: string }): ReactNode {
  const { user } = useAccount();
  const navigation = useNavigation<StackNavigationProp<StackRoutes, 'Feature'>>();
  useEffect(() => {
    const visit = () => {
      void request('/api/intern/zuletzt', { method: 'POST', body: { module: path } }).catch(() => undefined);
    };
    if (navigation.isFocused()) visit();
    return navigation.addListener('focus', visit);
  }, [navigation, path]);
  const views = useMemo(() => modules(userId, user.login), [userId, user.login]);
  const slug = path.replace(/^\/leitendenbereich\//, '');
  if (hasScreen(slug)) return <LoadedScreen key={slug} slug={slug} userId={userId} />;
  return <Workspace key={path} load={views[slug]} />;
}
