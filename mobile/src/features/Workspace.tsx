import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Image, Keyboard, ScrollView, ScrollViewContent, View, useKeyboardInset, useSafeAreaInsets } from 'nitro-ui-renderer';
import { ImageLoader } from 'nitro-ui-renderer/hybrids';
import { Button, Column, Copy, ErrorNotice } from '../ui/controls';
import { useDesign } from '../ui/design';
import { GroupItem } from '../ui/Group';
import { useTheme } from '../ui/theme';
import { useBack } from '../ui/useBack';
import { useTap } from '../ui/useTap';
import { ActionForm, Input } from './ActionForm';
import type { Action, Load, Row, Section } from './model';
import { fileBytes } from '../connection/api';
import { actionPage } from './actionResult';

interface Decision { action: Action; title?: string }
interface Page { load: Load; title?: string }
const pageSize = 25;

function Photo({ url }: { url: string }): ReactNode {
  const loader = useMemo(() => new ImageLoader(async () => {
    if (url.startsWith('/api/intern/')) return fileBytes(url);
    const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error('Das Foto ist nicht verfügbar.');
    return response.arrayBuffer();
  }, { allowCaching: false }), [url]);
  return <Image image={loader} resizeMode="contain" layout={{ height: 240, width: '100%' }} />;
}

function Actions({ actions, choose, title }: {
  actions?: Action[]; choose: (decision: Decision) => void; title?: string;
}): ReactNode {
  if (!actions?.length) return null;
  return (
    <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
      {actions.map((action, index) => (
        <Button key={index} label={action.label} variant="text" onPress={() => choose({ action, title })} />
      ))}
    </View>
  );
}

function Item({ row, open, choose }: { row: Row; open: (page: Page) => void; choose: (d: Decision) => void }): ReactNode {
  const design = useDesign();
  const theme = useTheme();
  const tap = useTap(() => { if (row.open) open({ load: row.open, title: row.title }); });
  return (
    <View layout={{ paddingHorizontal: design.rowInset, paddingVertical: 14, gap: 6 }}>
      <View gestureRecognizers={row.open ? tap : undefined}
        layout={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: row.open ? 50 : 0 }}>
        <View layout={{ flex: 1, gap: 4 }}>
          <Copy kind="strong">{row.title}</Copy>
          {!!row.subtitle && <Copy kind="meta">{row.subtitle}</Copy>}
          {!!row.detail && <Copy>{row.detail}</Copy>}
          {!!row.bar && <View layout={{ height: 6, width: `${row.bar * 100}%` }} style={{ background: theme.tint }} />}
          {row.imagePath?.startsWith('/api/intern/') && <Photo url={row.imagePath} />}
          {row.imageUrl?.startsWith('https://') && <Photo url={row.imageUrl} />}
        </View>
        {row.open && <Copy kind="heading" color="tint">›</Copy>}
      </View>
      <Actions actions={row.actions} choose={choose} title={row.title} />
    </View>
  );
}

function Details({ data, choose, open }: { data: Section; choose: (d: Decision) => void; open: (page: Page) => void }): ReactNode {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(pageSize);
  const term = query.trim().toLowerCase();
  const rows = term ? data.rows.filter(({ title, subtitle, detail }) =>
    [title, subtitle, detail].some((text) => text?.toLowerCase().includes(term))) : data.rows;
  const visible = rows.slice(0, limit);
  return (
    <View layout={{ gap: 12 }}>
      {!!data.title && <Copy kind="heading">{data.title}</Copy>}
      {!!data.description && <Copy>{data.description}</Copy>}
      <Actions actions={data.actions} choose={choose} title={data.title} />
      {data.rows.length > 8 && (
        <Input field={{ key: 'query', label: 'Suchen', placeholder: 'Liste durchsuchen' }}
          value={query} change={(q) => { setQuery(q); setLimit(pageSize); }} />
      )}
      {!rows.length && data.empty !== '' && <Copy kind="meta">{term ? 'Keine Treffer' : data.empty ?? 'Keine Einträge'}</Copy>}
      <View>
        {visible.map((row, i) => (
          <GroupItem key={i} isFirst={i === 0} isLast={i === visible.length - 1}>
            <Item row={row} open={open} choose={choose} />
          </GroupItem>
        ))}
      </View>
      {rows.length > limit && <Button label={`Weitere anzeigen · ${limit} von ${rows.length}`}
        onPress={() => setLimit(limit + pageSize)} />}
    </View>
  );
}

export function Workspace({ load, onBack }: { load: Load; onBack?: () => void }): ReactNode {
  const theme = useTheme();
  const design = useDesign();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const [stack, setStack] = useState<Page[]>([{ load }]);
  const page = stack[stack.length - 1];
  const [data, setData] = useState<Section>();
  const [decision, setDecision] = useState<Decision>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const locked = useRef(false);
  const sequence = useRef(0);

  const nested = stack.length > 1 || !!onBack;
  const back = () => stack.length > 1 ? show(stack.slice(0, -1)) : onBack?.();
  useBack(!decision && nested, back);

  function show(next: Page[], message = ''): void {
    void Keyboard.dismiss();
    setNotice(message);
    setError(undefined);
    setDecision(undefined);
    setData(undefined);
    setStack(next);
  }
  useEffect(() => {
    const current = ++sequence.current;
    page.load().then((result) => {
      if (current === sequence.current) setData(result);
    }).catch((reason: unknown) => {
      if (current === sequence.current) setError(problem(reason));
    });
    return () => { sequence.current++; };
  }, [page]);
  function reload(message = ''): void {
    show([...stack.slice(0, -1), { ...page, load: data?.reload ?? page.load }], message);
  }
  function choose(next: Decision): void {
    if (locked.current) return;
    if (next.action.direct && !next.action.confirm && !next.action.fields?.length) {
      void submit({}, next);
      return;
    }
    void Keyboard.dismiss();
    setDecision(next);
  }
  async function submit(values: Record<string, string>, selected = decision): Promise<void> {
    if (!selected || locked.current) return;
    locked.current = true;
    const current = sequence.current;
    void Keyboard.dismiss();
    setSaving(true);
    setError(undefined);
    try {
      const result = await selected.action.run(values);
      if (sequence.current !== current) return;
      if (typeof result === 'string') reload(result);
      else {
        // Refresh from a read-only loader on later visits, never replay a write.
        show([...stack, { load: actionPage(result), title: result.title }]);
      }
    } catch (reason) {
      if (sequence.current === current) setError(problem(reason));
    } finally {
      setSaving(false);
      locked.current = false;
    }
  }
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.page }}>
      <ScrollView key={decision ? 'form' : String(stack.length)} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{
          paddingTop: 12 + (decision || nested ? insets.top : 0), paddingLeft: design.gutter + insets.left, paddingRight: design.gutter + insets.right,
          paddingBottom: 32 + keyboard + insets.bottom,
        }}>
          <Column>
            {decision ? <ActionForm {...decision} submit={submit} saving={saving} error={error}
              cancel={() => { setError(undefined); setDecision(undefined); }} /> : (
              <View layout={{ gap: 12 }}>
                {nested && <View layout={{ alignItems: 'flex-start' }}>
                  <Button label="‹ Zurück" variant="text" onPress={back} />
                </View>}
                {!!notice && <Copy kind="strong" color="tint">{notice}</Copy>}
                {error && <ErrorNotice message={error} />}
                {saving && <Copy>Daten werden geladen …</Copy>}
                {data ? <Details data={data} choose={choose}
                  open={(next) => show([...stack, next])} /> : !error && <Copy>Daten werden geladen …</Copy>}
                {(data || error) && <Button label={error ? 'Wiederholen' : 'Aktualisieren'}
                  variant="text" onPress={() => reload()} />}
              </View>
            )}
          </Column>
        </ScrollViewContent>
      </ScrollView>
    </View>
  );
}

function problem(reason: unknown): string {
  return reason instanceof Error ? reason.message : 'Die Anfrage ist fehlgeschlagen.';
}
