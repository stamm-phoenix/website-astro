import type { ReactNode } from 'react';
import { ScrollView, ScrollViewContent, useSafeAreaInsets, View } from 'nitro-ui-renderer';
import { Button, Column, Copy, ErrorNotice } from './controls';
import { useDesign } from './design';
import { useFavorites } from './favorites';
import { ListRow, SectionHeading } from './Group';
import { useTheme } from './theme';

export function FavoritesScreen(): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  const insets = useSafeAreaInsets();
  const { selected, choices, tabs, status, reload, toggle } = useFavorites();
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.page }}>
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{
          paddingBottom: insets.bottom + 24,
          paddingLeft: insets.left + design.gutter,
          paddingRight: insets.right + design.gutter,
        }}>
          <Column>
            <SectionHeading>In der Navigationsleiste</SectionHeading>
            <View layout={{ gap: 8, paddingHorizontal: design.rowInset }}>
              <Copy kind="strong">{tabs.map((tab) => tab.label).join(' · ')}</Copy>
              <Copy kind="meta">Die ersten drei Favoriten stehen unten in der Leiste. Freie Plätze füllt die App wie die Website. Änderungen gelten auf allen Geräten.</Copy>
              {status === 'error' && (
                <View>
                  <ErrorNotice message="Die Auswahl konnte nicht abgeglichen werden." />
                  <Button label="Neu laden" onPress={reload} />
                </View>
              )}
              {status === 'loading' && <Copy kind="meta">Favoriten werden geladen …</Copy>}
              {status === 'saving' && <Copy kind="meta">Wird gespeichert …</Copy>}
            </View>
            <SectionHeading>Favoriten</SectionHeading>
            {status !== 'error' && choices.map(({ url, title }, index) => (
              <ListRow key={url} title={title} isFirst={index === 0} isLast={index === choices.length - 1}
                onPress={() => toggle(url)}
                trailing={<Copy kind="strong" color={selected.includes(url) ? 'tint' : 'muted'}>
                  {selected.includes(url) ? '★' : '☆'}
                </Copy>}
              />
            ))}
          </Column>
        </ScrollViewContent>
      </ScrollView>
    </View>
  );
}
