import type { ReactNode } from 'react';
import { View } from 'nitro-ui-renderer';
import type { TaskProject, TaskTemplate } from 'api/lib/aufgaben-model';
import { Button, Copy } from '../../ui/controls';
import { GroupItem } from '../../ui/Group';
import type { Overview } from './model';

export function Projects({ overview, busy, onAdd, onEdit, onRemove, onEvent }: {
  overview: Overview;
  busy: boolean;
  onAdd: () => void;
  onEdit: (project: TaskProject) => void;
  onRemove: (project: TaskProject) => void;
  onEvent: (id: string) => void;
}): ReactNode {
  return (
    <View layout={{ gap: 12 }}>
      {!busy && <Button label="Projekt anlegen" onPress={onAdd} />}
      {!overview.projects.length && <Copy kind="meta">Noch keine Projekte.</Copy>}
      <View>
        {overview.projects.map((target, index) => {
          const count = overview.tasks.filter((task) => task.projectId === target.id && task.state === 'offen').length;
          return (
            <GroupItem key={target.id} isFirst={index === 0} isLast={index === overview.projects.length - 1}>
              <View layout={{ padding: 14, gap: 4 }}>
                <Copy kind="strong">{target.title}</Copy>
                <Copy kind="meta">{count === 1 ? '1 offene Aufgabe' : `${count} offene Aufgaben`}</Copy>
                {!busy && <>
                  {target.campflowId && <Button label="CampFlow-Aktion öffnen" variant="text"
                    onPress={() => onEvent(target.campflowId)} />}
                  <Button label="Projekt bearbeiten" variant="text" onPress={() => onEdit(target)} />
                  <Button label="Projekt löschen" variant="text" onPress={() => onRemove(target)} />
                </>}
              </View>
            </GroupItem>
          );
        })}
      </View>
    </View>
  );
}

export function Templates({ overview, busy, onAdd, onEdit, onExport }: {
  overview: Overview;
  busy: boolean;
  onAdd: () => void;
  onEdit: (template: TaskTemplate) => void;
  onExport: (template: TaskTemplate) => void;
}): ReactNode {
  return (
    <View layout={{ gap: 12 }}>
      {!busy && <Button label="Vorlage anlegen" onPress={onAdd} />}
      {!overview.templates.length && <Copy kind="meta">Noch keine Vorlagen.</Copy>}
      <View>
        {overview.templates.map((target, index) => (
          <GroupItem key={target.id} isFirst={index === 0} isLast={index === overview.templates.length - 1}>
            <View layout={{ padding: 14, gap: 4 }}>
              <Copy kind="strong">{target.title}</Copy>
              <Copy kind="meta">{target.items.length === 1 ? '1 Aufgabe' : `${target.items.length} Aufgaben`}</Copy>
              {!busy && <>
                <Button label="Vorlage bearbeiten" variant="text" onPress={() => onEdit(target)} />
                <Button label="Checkliste als PDF speichern" variant="text" onPress={() => onExport(target)} />
              </>}
            </View>
          </GroupItem>
        ))}
      </View>
    </View>
  );
}
