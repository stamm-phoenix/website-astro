import type { ReactNode } from 'react';
import { View } from 'nitro-ui-renderer';
import { Copy } from './controls';
import { useTheme } from './theme';

export function DemoNotice(): ReactNode {
  const theme = useTheme();
  return (
    <View layout={{ marginTop: 12, padding: 12 }} style={{ background: theme.warningSoft, cornerRadius: 2 }}>
      <Copy kind="strong" color="warning">Beispielaufgaben</Copy>
      <Copy kind="meta" color="text" marginTop={2}>
        Beim Neustart der App werden die Beispiele zurückgesetzt.
      </Copy>
    </View>
  );
}
