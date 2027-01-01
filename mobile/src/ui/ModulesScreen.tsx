import { useMemo, useRef, useState, type ReactNode } from 'react';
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
import { Button, Column, Copy, OpenFailure } from './controls';
import searchIcon from './icons/search.svg';
import { ModuleRow } from './ModuleRow';
import { useTheme } from './theme';
import { useOpenStaff, type StaffTarget } from './useOpenStaff';

const overview: StaffTarget = { title: 'Übersicht' };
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

function createSource(): ListDataSource<Rows> {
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
  source.replaceData(toRows(searchModules('')));
  return source;
}

interface ModuleListProps {
  source: ListDataSource<Rows>;
  onOpen: (target: StaffTarget) => void;
}

// Eigene Komponenten, damit die Tastaturanimation nicht den ganzen Bildschirm neu rendert.
function ModuleList({ source, onOpen }: ModuleListProps): ReactNode {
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
      estimatedItemSize={72}
      contentPadding={{
        left: insets.left + 16,
        right: insets.right + 16,
        bottom: insets.bottom + keyboardInset + 24,
      }}
    />
  );
}

function KeyboardDoneButton(): ReactNode {
  if (useKeyboardInset() === 0) return null;
  return <Button label="Fertig" variant="text" onPress={() => void Keyboard.dismiss()} />;
}

export function ModulesScreen(): ReactNode {
  const theme = useTheme();
  const colorScheme = useColorScheme();
  const insets = useSafeAreaInsets();
  const opener = useOpenStaff();
  const input = useRef<TextInputRef>(null);
  const [source] = useState(createSource);
  const [query, setQuery] = useState('');
  const [count, setCount] = useState(source.itemCount);
  const { open } = opener;

  const openModule = useMemo(
    () => (target: StaffTarget) => {
      void Keyboard.dismiss();
      open(target);
    },
    [open],
  );

  function search(text: string): void {
    const results = searchModules(text);
    source.replaceData(toRows(results));
    setQuery(text);
    setCount(results.length);
  }

  function clear(): void {
    // setText löst onTextChanged nicht aus.
    input.current?.setText('');
    search('');
  }

  return (
    <View layout={{ flex: 1, paddingTop: insets.top + 12 }} style={{ background: theme.page }}>
      <View layout={{ paddingLeft: insets.left + 16, paddingRight: insets.right + 16 }}>
        <Column>
          <View layout={{ paddingHorizontal: 4 }}>
            <Copy kind="title">Bereiche</Copy>
          </View>
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              minHeight: Platform.select({ ios: 48, android: 56 }),
              marginTop: 16,
              paddingLeft: 20,
              paddingRight: 8,
            }}
            style={{ background: theme.field, cornerRadius: Platform.select({ ios: 24, android: 28 }) }}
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
              onTextChanged={(change) => search(change.text)}
              layout={{ flex: 1, minHeight: 48 }}
              // Ohne eigene Fläche zeichnet Android den Unterstrich eines EditText.
              style={{ background: theme.field }}
            />
            {query !== '' && <Button label="Leeren" variant="text" onPress={clear} />}
          </View>
          <View layout={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingLeft: 20 }}>
            <View layout={{ flex: 1 }}>
              <Copy kind="meta">{count === 1 ? '1 Bereich' : `${count} Bereiche`}</Copy>
            </View>
            <KeyboardDoneButton />
          </View>
          <OpenFailure opener={opener} />
        </Column>
      </View>
      {count === 0 ? (
        <View layout={{ paddingLeft: insets.left + 36, paddingRight: insets.right + 36 }}>
          <Column>
            <Copy>{`Kein Bereich passt zu „${query}“.`}</Copy>
            <View layout={{ alignItems: 'flex-start', marginTop: 16 }}>
              <Button label="Übersicht öffnen" onPress={() => openModule(overview)} />
            </View>
          </Column>
        </View>
      ) : (
        <ModuleList source={source} onOpen={openModule} />
      )}
    </View>
  );
}
