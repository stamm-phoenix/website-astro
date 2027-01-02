import type { ReactNode } from 'react';
import type { AppearancePreference } from '../platform/appearance';
import { ScrollView, ScrollViewContent, useSafeAreaInsets, View } from 'nitro-ui-renderer';
import { setAppearance, useAppearance } from './appearance';
import { Column, Copy } from './controls';
import { useDesign } from './design';
import { ListRow, SectionHeading } from './Group';
import { useTheme } from './theme';

interface Choice {
  value: AppearancePreference;
  title: string;
  description: string;
}

const choices: Choice[] = [
  { value: 'auto', title: 'Automatisch', description: 'One UI auf Samsung-Geräten, sonst Material' },
  { value: 'one-ui', title: 'One UI', description: 'Schwebende Leiste, viel Platz über den Titeln und runde Listen' },
  { value: 'material', title: 'Material', description: 'Kompakte Titel und einzeln abgesetzte Einträge' },
];

/** Kurzform der Auswahl, etwa „Automatisch (One UI)“. */
export function useAppearanceLabel(): string {
  const { preference, style } = useAppearance();
  const name = style === 'one-ui' ? 'One UI' : 'Material';
  return preference === 'auto' ? `Automatisch (${name})` : name;
}

function Radio({ selected }: { selected: boolean }): ReactNode {
  const theme = useTheme();
  return (
    <View
      layout={{ width: 22, height: 22, borderWidth: 2, alignItems: 'center', justifyContent: 'center' }}
      style={{ borderColor: selected ? theme.tint : theme.muted, cornerRadius: 11 }}
    >
      {selected && <View layout={{ width: 10, height: 10 }} style={{ background: theme.tint, cornerRadius: 5 }} />}
    </View>
  );
}

/** Auswahl der Android-Gestaltung. Auf iOS führt kein Weg hierher. */
export function AppearanceScreen(): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  const insets = useSafeAreaInsets();
  const { preference } = useAppearance();
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.page }}>
      <ScrollView contentInsetAdjustmentBehavior="never">
        <ScrollViewContent
          layout={{
            paddingBottom: insets.bottom + 24,
            paddingLeft: insets.left + design.gutter,
            paddingRight: insets.right + design.gutter,
          }}
        >
          <Column>
            <SectionHeading>Gestaltung</SectionHeading>
            {choices.map(({ value, title, description }, index) => (
              <ListRow
                key={value}
                title={title}
                description={description}
                isFirst={index === 0}
                isLast={index === choices.length - 1}
                onPress={() => setAppearance(value)}
                leading={<Radio selected={preference === value} />}
                // NitroUI meldet TalkBack keinen Auswahlzustand, deshalb steht er auch als Text da.
                trailing={preference === value && <Copy kind="meta" color="tint">Ausgewählt</Copy>}
              />
            ))}
          </Column>
        </ScrollViewContent>
      </ScrollView>
    </View>
  );
}
