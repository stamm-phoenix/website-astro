import type { ReactNode } from 'react';
import { View, type Corner } from 'nitro-ui-renderer';
import { Copy } from './controls';
import { useDesign } from './design';
import { useTheme } from './theme';
import { useTap } from './useTap';

function groupCorners(isFirst: boolean, isLast: boolean): Corner[] {
  const top: Corner[] = isFirst ? ['topLeft', 'topRight'] : [];
  const bottom: Corner[] = isLast ? ['bottomLeft', 'bottomRight'] : [];
  return [...top, ...bottom];
}

export function SectionHeading({ children }: { children: string }): ReactNode {
  const design = useDesign();
  return (
    <View
      layout={{
        paddingHorizontal: design.rowInset,
        marginTop: design.sectionGap,
        marginBottom: design.sectionLabelGap,
      }}
    >
      <Copy kind="section">{children}</Copy>
    </View>
  );
}

interface GroupItemProps {
  isFirst: boolean;
  isLast: boolean;
  /** Einzug der Trennlinie, damit sie am Text beginnt. */
  lineInset?: number;
  children: ReactNode;
}

/** Fläche eines Eintrags in einer Gruppe. Nur der erste und der letzte Eintrag sind abgerundet. */
export function GroupItem({ isFirst, isLast, lineInset, children }: GroupItemProps): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  return (
    <View
      layout={{ marginBottom: design.rowSeparator === 'gap' && !isLast ? 2 : 0 }}
      style={{
        background: theme.card,
        cornerRadius: design.cardRadius,
        cornerCurve: 'continuous',
        maskedCorners: groupCorners(isFirst, isLast),
      }}
    >
      {children}
      {design.rowSeparator === 'line' && !isLast && (
        <View
          layout={{ height: 1, marginLeft: lineInset ?? design.rowInset, marginRight: design.rowInset }}
          style={{ background: theme.line }}
        />
      )}
    </View>
  );
}

const leadingSize = 24;
const leadingGap = 16;

interface ListRowProps extends Pick<GroupItemProps, 'isFirst' | 'isLast'> {
  title: string;
  description?: string;
  onPress: () => void;
  /** 24 Punkte breites Element vor dem Text. */
  leading?: ReactNode;
  trailing?: ReactNode;
}

/** Antippbarer Eintrag einer Gruppe. */
export function ListRow({ title, description, onPress, leading, trailing, isFirst, isLast }: ListRowProps): ReactNode {
  const design = useDesign();
  const gestures = useTap(onPress);
  const hasLeading = leading !== undefined;
  return (
    <GroupItem
      isFirst={isFirst}
      isLast={isLast}
      lineInset={hasLeading ? design.rowInset + leadingSize + leadingGap : undefined}
    >
      <View
        gestureRecognizers={gestures}
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: leadingGap,
          minHeight: design.rowMinHeight,
          paddingHorizontal: design.rowInset,
          paddingVertical: 12,
        }}
      >
        {hasLeading && (
          <View layout={{ width: leadingSize, height: leadingSize, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}>
            {leading}
          </View>
        )}
        <View layout={{ flex: 1 }}>
          <Copy kind="strong">{title}</Copy>
          {description !== undefined && <Copy kind="meta" marginTop={2}>{description}</Copy>}
        </View>
        {trailing}
      </View>
    </GroupItem>
  );
}
