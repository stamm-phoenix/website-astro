import { useDeferredValue, useMemo, type ReactNode } from 'react';
import { View } from 'nitro-ui-renderer';
import { visibleGroups } from '../modules/catalog';
import { searchStaffModules } from '../modules/generated/staffSearch';
import tabIcons from '../modules/generated/tabIcons';
import { useAccount } from './account';
import { Copy } from './controls';
import { SectionHeading } from './Group';
import { ModuleRow } from './ModuleRow';
import { useOpenFeature } from './useOpenFeature';

/** So viele Gruppen füllen den ersten Bildschirm. Die übrigen folgen gleich danach. */
const firstGroups = 3;

export function AreaGroups({ query }: { query: string }): ReactNode {
  const { roles } = useAccount().user;
  const open = useOpenFeature();
  const complete = useDeferredValue(true, false);
  const available = useMemo(() => visibleGroups(roles).filter(({ modules }) => modules.length), [roles]);
  const groups = useMemo(() => searchStaffModules(query, available), [query, available]);
  if (!groups.length) return <Copy marginTop={16}>{'Kein Bereich passt zu „' + query + '“.'}</Copy>;
  return (
    <View>
      {(complete ? groups : groups.slice(0, firstGroups)).map(({ id, title, modules }) => (
        <View key={id}>
          <SectionHeading>{title}</SectionHeading>
          {modules.map((item, i) => (
            <ModuleRow key={item.href} item={item}
              icon={tabIcons[item.href]} isFirst={!i} isLast={i === modules.length - 1} onOpen={open} />
          ))}
        </View>
      ))}
    </View>
  );
}
