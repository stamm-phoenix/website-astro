import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'nitro-ui-core';
import {
  Image,
  Keyboard,
  List,
  ListDataSource,
  TextInput,
  useColorScheme,
  useKeyboardInset,
  useSafeAreaInsets,
  View,
  type ListRenderers,
  type TextInputRef,
} from 'nitro-ui-renderer';
import { searchModules, type StaffLink } from '../modules/catalog';
import { useAccount } from './account';
import { Button, Column, Copy } from './controls';
import { useDesign } from './design';
import { GlassSurface, hasGlass } from './GlassSurface';
import searchIcon from './icons/search.svg';
import { ModuleRow } from './ModuleRow';
import type { FeatureTarget } from './routes';
import { useTheme } from './theme';
import { useOpenFeature } from './useOpenFeature';

const searchSymbol = Platform.select({
  ios: { sfSymbol: 'magnifyingglass', weight: 'medium' } as const,
  android: searchIcon,
});

interface RowData {
  link: StaffLink;
  isFirst: boolean;
  isLast: boolean;
}

interface Rows {
  link: RowData;
}

function toRows(links: StaffLink[]): { type: 'link'; key: string; data: RowData }[] {
  return links.map((link, index) => ({
    type: 'link',
    key: `${link.title} ${link.url}`,
    data: { link, isFirst: index === 0, isLast: index === links.length - 1 },
  }));
}

function createSource(links: StaffLink[]): ListDataSource<Rows> {
  const source = new ListDataSource<Rows>({
    // Beim Tippen bleiben die Zellen der weiter passenden Bereiche unverändert.
    isContentEqualByType: {
      link: ({ data: before }, { data: after }) =>
        before.isFirst === after.isFirst &&
        before.isLast === after.isLast &&
        before.link.title === after.link.title &&
        before.link.description === after.link.description &&
        before.link.url === after.link.url,
    },
  });
  source.replaceData(toRows(links));
  return source;
}

interface ModuleListProps {
  source: ListDataSource<Rows>;
  onOpen: (target: FeatureTarget) => void;
}

// Eigene Komponenten, damit die Tastaturanimation nicht den ganzen Bildschirm neu rendert.
function ModuleList({ source, onOpen }: ModuleListProps): ReactNode {
  const design = useDesign();
  const insets = useSafeAreaInsets();
  const keyboardInset = useKeyboardInset();
  const renderers = useMemo<ListRenderers<Rows>>(
    () => ({
      link: ({ item }) => (
        <Column>
          <ModuleRow {...item.data} onOpen={onOpen} />
        </Column>
      ),
    }),
    [onOpen],
  );
  return (
    <List
      dataSource={source}
      renderers={renderers}
      estimatedItemSize={design.rowMinHeight}
      contentPadding={{
        left: insets.left + design.gutter,
        right: insets.right + design.gutter,
        bottom: insets.bottom + keyboardInset + 24,
      }}
    />
  );
}

/** Die freie Fläche über dem Titel weicht der Tastatur. */
function HeaderSpace(): ReactNode {
  const { headerSpace } = useDesign();
  const keyboardInset = useKeyboardInset();
  return <View layout={{ height: Math.max(0, headerSpace - keyboardInset) }} />;
}

function KeyboardDoneButton(): ReactNode {
  if (useKeyboardInset() === 0) return null;
  return <Button label="Fertig" variant="tonal" onPress={() => void Keyboard.dismiss()} />;
}

export function ModulesScreen(): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  const colorScheme = useColorScheme();
  const insets = useSafeAreaInsets();
  const { roles } = useAccount().user;
  const openFeature = useOpenFeature();
  const input = useRef<TextInputRef>(null);
  const [query, setQuery] = useState('');
  const links = useMemo(() => searchModules(query, roles), [query, roles]);
  const [source] = useState(() => createSource(links));
  const count = links.length;

  // Auch geänderte Rollen müssen die Liste erreichen, nicht nur eine neue Suche.
  useLayoutEffect(() => source.replaceData(toRows(links)), [source, links]);

  function clear(): void {
    // setText löst onTextChanged nicht aus.
    input.current?.setText('');
    setQuery('');
  }

  return (
    <View layout={{ flex: 1, paddingTop: insets.top + 12 }} style={{ background: theme.page }}>
      <View layout={{ paddingLeft: insets.left + design.gutter, paddingRight: insets.right + design.gutter }}>
        <Column>
          <HeaderSpace />
          <View layout={{ paddingHorizontal: design.style === 'one-ui' ? design.rowInset : 4 }}>
            <Copy kind="title">Bereiche</Copy>
          </View>
          <GlassSurface
            interactive
            cornerRadius={design.fieldRadius}
            fallback={theme.field}
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              minHeight: design.fieldMinHeight,
              marginTop: 16,
              paddingLeft: 20,
              paddingRight: 18,
            }}
          >
            <Image
              image={searchSymbol}
              resizeMode="contain"
              layout={{ width: 20, height: 20, flexShrink: 0 }}
              style={{ tintColor: theme.muted }}
            />
            <TextInput
              // Android übernimmt die Textfarbe beim Erzeugen, deshalb braucht ein Themenwechsel ein neues Feld.
              key={colorScheme}
              ref={input}
              defaultValue={query}
              placeholder="Bereich suchen"
              onTextChanged={(change) => setQuery(change.text)}
              layout={{ flex: 1, minHeight: 48 }}
              // Ohne eigene Fläche zeichnet Android den Unterstrich eines EditText.
              style={{ background: hasGlass ? undefined : theme.field }}
            />
            {query !== '' && <Button label="Leeren" variant="text" onPress={clear} />}
          </GlassSurface>
          <View layout={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingLeft: 20 }}>
            <View layout={{ flex: 1 }}>
              <Copy kind="meta">{count === 1 ? '1 Bereich' : `${count} Bereiche`}</Copy>
            </View>
            <KeyboardDoneButton />
          </View>
        </Column>
      </View>
      {count === 0 ? (
        <View layout={{ paddingLeft: insets.left + design.gutter + design.rowInset, paddingRight: insets.right + design.gutter + design.rowInset }}>
          <Column>
            <Copy>{query === '' ? 'Keine Bereiche verfügbar.' : `Kein Bereich passt zu „${query}“.`}</Copy>
          </Column>
        </View>
      ) : (
        <ModuleList source={source} onOpen={openFeature} />
      )}
    </View>
  );
}
