import type { ReactNode } from 'react';
import { Image, View } from 'nitro-ui-renderer';
import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation';
import type { StaffModule } from '../modules/generated/staffModuleTypes';
import tabIcons from '../modules/generated/tabIcons';
import { Button, Copy } from '../ui/controls';
import { ListRow, SectionHeading } from '../ui/Group';
import type { StackRoutes } from '../ui/routes';
import { useOpenFeature } from '../ui/useOpenFeature';
import { useTap } from '../ui/useTap';
import { useTheme } from '../ui/theme';
import type { Dashboard } from './useDashboard';
import { useAccount } from '../ui/account';
import { searchModules } from '../modules/catalog';

function Tile({ item }: { item: StaffModule }): ReactNode {
  const open = useOpenFeature();
  const theme = useTheme();
  const tap = useTap(() => open({ path: item.href, title: item.title }));
  const icon = tabIcons[item.href];
  return (
    <View gestureRecognizers={tap} layout={{ width: '25%', paddingHorizontal: 2, alignItems: 'center', gap: 7, paddingVertical: 10 }}>
      {icon && <Image image={icon} resizeMode="contain" layout={{ width: 26, height: 26 }} style={{ tintColor: theme.tint }} />}
      <Copy kind="meta" color="text">{item.shortcut ?? item.title}</Copy>
    </View>
  );
}

export function Overview({ personal, common, cards, results }: Dashboard): ReactNode {
  const navigation = useNavigation<StackNavigationProp<StackRoutes, 'Root'>>();
  const open = useOpenFeature();
  const links = searchModules('', useAccount().user.roles);
  return (
    <View>
      {personal.length > 0 && (
        <View>
          <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16 }}>
            <Copy kind="heading">Deine Bereiche</Copy>
            <Button label="Bearbeiten" variant="text" onPress={() => navigation.navigate('Favorites')} />
          </View>
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {personal.map((item) => <Tile key={item.href} item={item} />)}
          </View>
        </View>
      )}
      {common.length > 0 && <SectionHeading>Oft genutzt</SectionHeading>}
      {common.map((item, index) => (
        <ListRow key={item.href} title={item.title} isFirst={!index} isLast={index === common.length - 1}
          onPress={() => open({ path: item.href, title: item.title })} />
      ))}
      <SectionHeading>Für dich</SectionHeading>
      {cards.map(({ slug, title }, index) => {
        const path = '/leitendenbereich/' + slug;
        const lines = results[slug];
        return (
          <ListRow key={path} title={title} isFirst={!index} isLast={index === cards.length - 1}
            description={lines === null ? 'Laden fehlgeschlagen' : !lines ? 'Wird geladen …' : lines.join('\n') || 'Nichts offen'}
            onPress={() => open({ path, title: links.find((item) => item.url === path)?.title ?? title })} />
        );
      })}
    </View>
  );
}
