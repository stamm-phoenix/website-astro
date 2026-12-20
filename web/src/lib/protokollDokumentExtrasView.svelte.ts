/**
 * The tasks and dates of an agenda item as the Svelte component below its text
 * (`protokollDokumentViews.svelte.ts` holds the other node views).
 */
import { mount, unmount } from 'svelte';
import type { NodeViewRenderer } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import ProtokollPunktExtras from '../components/protokolle/ProtokollPunktExtras.svelte';
import { PUNKTE_META } from './protokollDokumentNodes';
import { el, parentOf } from './protokollDokumentViews.svelte';
import type { DokumentViews, Synced } from './protokollDokumentViews.svelte';
import type {
  OffeneAufgabe,
  PersonOption,
  ProtokollAktion,
  ProtokollAufgabe,
  ProtokollProjekt,
  ProtokollZeitraum,
  PunktTermin,
} from '../../../api/lib/protokoll-editor-model';

interface ExtrasAttrs {
  aufgaben: ProtokollAufgabe[];
  termine: PunktTermin[];
  projekt: ProtokollProjekt | null;
  offeneAufgaben: OffeneAufgabe[];
  zeitraum: ProtokollZeitraum | null;
}

interface ExtrasProps extends ExtrasAttrs {
  aktion: ProtokollAktion | null;
  nummer: string;
  personen: PersonOption[];
  isSub: boolean;
  unterpunkte: number;
  onAddUnterpunkt: () => void;
}

function extrasKey(attrs: ExtrasAttrs): string {
  return JSON.stringify([
    attrs.aufgaben,
    attrs.termine,
    attrs.projekt,
    attrs.offeneAufgaben,
    attrs.zeitraum,
  ]);
}

/** A copy of the node's data, so the component never changes the node itself. */
function extrasAttrs(node: PMNode): ExtrasAttrs {
  const attrs = node.attrs as ExtrasAttrs;
  return {
    aufgaben: structuredClone(attrs.aufgaben),
    termine: structuredClone(attrs.termine),
    projekt: attrs.projekt ? structuredClone(attrs.projekt) : null,
    offeneAufgaben: structuredClone(attrs.offeneAufgaben),
    zeitraum: attrs.zeitraum ? structuredClone(attrs.zeitraum) : null,
  };
}

/** The tasks and dates of an item as the Svelte component, writing into the node's attributes. */
export function extrasView(views: DokumentViews): NodeViewRenderer {
  return ({ node: first, editor, getPos }) => {
    let node = first;
    const dom = el('div', 'punkt-extras');
    dom.contentEditable = 'false';
    const props: ExtrasProps = $state({
      ...extrasAttrs(node),
      aktion: null,
      nummer: '',
      personen: views.hooks.personen,
      isSub: false,
      unterpunkte: 0,
      onAddUnterpunkt: () => {
        const punktId = parentOf(editor, getPos)?.node.attrs.id as string | undefined;
        if (punktId) views.hooks.onAddUnterpunkt(punktId);
      },
    });
    /** What the node holds; the component's changes are written back only when they differ. */
    let known = extrasKey(node.attrs as ExtrasAttrs);
    const instance = mount(ProtokollPunktExtras, { target: dom, props });
    const stop = $effect.root(() => {
      $effect(() => {
        const next: ExtrasAttrs = {
          aufgaben: $state.snapshot(props.aufgaben),
          termine: $state.snapshot(props.termine),
          projekt: $state.snapshot(props.projekt),
          offeneAufgaben: $state.snapshot(props.offeneAufgaben),
          zeitraum: $state.snapshot(props.zeitraum),
        };
        const key = extrasKey(next);
        if (key === known) return;
        known = key;
        const pos = getPos();
        if (pos === undefined || editor.isDestroyed) return;
        editor.view.dispatch(
          editor.state.tr.setMeta(PUNKTE_META, true).setNodeMarkup(pos, undefined, next)
        );
      });
    });

    const synced: Synced = {
      sync() {
        const parent = parentOf(editor, getPos);
        if (!parent) return;
        props.nummer = views.nummern.get(parent.node.attrs.id) ?? '';
        props.isSub = parent.node.type.name === 'unterpunkt';
        props.unterpunkte = parent.node.childCount - 3;
        const aktion = parent.node.child(0).attrs.aktion as ProtokollAktion | null;
        if (aktion?.id !== props.aktion?.id) props.aktion = aktion ? structuredClone(aktion) : null;
        props.personen = views.hooks.personen;
      },
    };
    views.add(synced);

    return {
      dom,
      update(next: PMNode) {
        if (next.type !== node.type) return false;
        node = next;
        const key = extrasKey(next.attrs as ExtrasAttrs);
        if (key !== known) {
          known = key;
          Object.assign(props, extrasAttrs(next));
        }
        return true;
      },
      // Everything inside is the component's: the editor neither handles its events nor
      // reads its changes
      stopEvent: () => true,
      ignoreMutation: () => true,
      destroy() {
        views.remove(synced);
        stop();
        void unmount(instance);
      },
    };
  };
}
