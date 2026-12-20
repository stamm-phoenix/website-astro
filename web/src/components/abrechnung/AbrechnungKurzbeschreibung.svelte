<script lang="ts">
  import { tick, untrack } from 'svelte';
  import ActionButton from '../ui/ActionButton.svelte';
  import KurzbeschreibungKopf from './KurzbeschreibungKopf.svelte';
  import ZeitplanBlockZeile from './ZeitplanBlockZeile.svelte';
  import ZeitplanTagAktionen from './ZeitplanTagAktionen.svelte';
  import ZeitplanUebernehmen from './ZeitplanUebernehmen.svelte';
  import StatusNotice from '../pflege/StatusNotice.svelte';
  import { zeitplanZeilen } from '../../lib/abrechnungStore.svelte';
  import type { AbrechnungSession } from '../../lib/abrechnungStore.svelte';
  import { confirmAction } from '../../lib/confirm';
  import {
    blockeAusZeilen,
    dropBlock,
    ensureTage,
    moveBlock,
  } from '../../lib/kurzbeschreibungBloecke';
  import { todayIso } from '../../lib/format';
  import { downloadKurzbeschreibung } from '../../lib/kurzbeschreibungDownload';
  import { BlockDrag } from '../../lib/zeitplanDrag.svelte';
  import {
    MAX_ZEITBLOCK_TEXT,
    MAX_ZEITBLOECKE_PRO_TAG,
    MAX_ZEITPLAN_TAGE,
    aktionTage,
    mitId,
    nachUhrzeit,
    naechsterBeginn,
    nextDay,
    tagTitel,
    zeitplanTage,
  } from '../../lib/kurzbeschreibung';
  import type { ZeitBlock, ZeitplanTag } from '../../lib/kurzbeschreibung';
  import type { Abrechnung } from '../../lib/types/abrechnung';

  interface Props {
    abrechnung: Abrechnung;
    session: AbrechnungSession;
  }

  let { abrechnung, session }: Props = $props();

  const event = $derived(abrechnung.event);
  const kurz = $derived(session.kurzbeschreibung);
  /** The days as entered, or the days of the Aktion until something was entered. */
  const tage = $derived(zeitplanTage(kurz, event.start_date, event.end_date));
  const aktionsTage = $derived(new Set(aktionTage(event.start_date, event.end_date)));
  const blockCount = $derived(tage.reduce((sum, tag) => sum + tag.bloecke.length, 0));
  /** Something the PDF would show; empty blocks, as the PDF leaves them out, do not count. */
  const filled = $derived(
    kurz.einleitung.trim() !== '' ||
      tage.some((tag) =>
        tag.bloecke.some(
          (block) => block.text.trim() !== '' || block.von !== '' || block.bis !== ''
        )
      )
  );

  let resetZeitplan = $state<(() => void) | undefined>();
  let pdfBusy = $state(false);
  let pdfError = $state<string | null>(null);
  /** Result of the last action on the Zeitplan, e.g. a file read or a block deleted. */
  let notice = $state<{ text: string; kind: 'success' | 'error' | 'warning' } | null>(null);
  /** The last deleted block, to bring it back. */
  let deleted = $state<{ block: ZeitBlock; datum: string; index: number } | null>(null);
  // Days with the field for several lines open, and what was typed there; kept in the store so
  // they survive a change of tab
  untrack(() => {
    zeitplanZeilen[abrechnung.event.id] ??= {};
  });
  const quick = $derived(zeitplanZeilen[event.id] ?? {});

  function editable(): ZeitplanTag[] {
    return ensureTage(session.kurzbeschreibung, tage);
  }

  function say(text: string, kind: 'success' | 'error' | 'warning' = 'success'): void {
    notice = { text, kind };
    deleted = null;
  }

  async function focusField(id: string): Promise<void> {
    await tick();
    document.getElementById(id)?.focus();
  }

  function setField(tagIndex: number, id: string, field: 'von' | 'bis' | 'text', value: string) {
    const block = editable()[tagIndex]?.bloecke.find((b) => b.id === id);
    if (block) block[field] = value;
  }

  /** Adds a block after `afterIndex` (at the end without), starting where the one before ended. */
  async function addBlock(tagIndex: number, afterIndex?: number): Promise<void> {
    const tag = editable()[tagIndex];
    if (!tag || tag.bloecke.length >= MAX_ZEITBLOECKE_PRO_TAG) return;
    const at = afterIndex === undefined ? tag.bloecke.length : afterIndex + 1;
    const block = mitId({ von: naechsterBeginn(tag.bloecke.slice(0, at)), bis: '', text: '' });
    tag.bloecke.splice(at, 0, block);
    notice = null;
    await focusField(`block-${block.id}-${block.von ? 'bis' : 'von'}`);
  }

  /** Moves a block up or down; at the edge of a day it moves on to the day before or after. */
  async function move(tagIndex: number, index: number, delta: -1 | 1): Promise<void> {
    const days = editable();
    const result = moveBlock(days, tagIndex, index, delta);
    if (result.kind === 'full') {
      say(
        `${tagTitel(result.datum)} hat schon ${MAX_ZEITBLOECKE_PRO_TAG} Blöcke. Lösche dort zuerst einen.`,
        'warning'
      );
      return;
    }
    const block = result.block;
    notice = null;
    await tick();
    const button = document.getElementById(`block-${block.id}-${delta < 0 ? 'hoch' : 'runter'}`);
    if (button instanceof HTMLButtonElement && !button.disabled) button.focus();
    else document.getElementById(`block-${block.id}-${delta < 0 ? 'runter' : 'hoch'}`)?.focus();
  }

  async function remove(tagIndex: number, index: number): Promise<void> {
    const tag = editable()[tagIndex];
    const [block] = tag.bloecke.splice(index, 1);
    if (block.text.trim() || block.von || block.bis) {
      notice = null;
      deleted = { block, datum: tag.datum, index };
    }
    await tick();
    const next = tag.bloecke[Math.min(index, tag.bloecke.length - 1)];
    document.getElementById(next ? `block-${next.id}-text` : `tag-${tag.datum}-neu`)?.focus();
  }

  async function undoDelete(): Promise<void> {
    if (!deleted) return;
    const { block, datum, index } = deleted;
    const tag = editable().find((t) => t.datum === datum);
    if (!tag) {
      deleted = null;
      notice = {
        text: `${tagTitel(datum)} gibt es nicht mehr im Zeitplan. Der Block lässt sich nicht zurückholen.`,
        kind: 'warning',
      };
      return;
    }
    // Without room the block stays deleted but can still be brought back
    if (tag.bloecke.length >= MAX_ZEITBLOECKE_PRO_TAG) {
      notice = {
        text: `${tagTitel(datum)} hat schon ${MAX_ZEITBLOECKE_PRO_TAG} Blöcke. Lösche dort zuerst einen anderen und tippe dann noch einmal auf „Rückgängig“.`,
        kind: 'warning',
      };
      return;
    }
    deleted = null;
    notice = null;
    tag.bloecke.splice(Math.min(index, tag.bloecke.length), 0, block);
    await focusField(`block-${block.id}-text`);
  }

  function sortDay(tagIndex: number): void {
    const tag = editable()[tagIndex];
    tag.bloecke = nachUhrzeit(tag.bloecke);
    say(`${tagTitel(tag.datum)} nach Uhrzeit sortiert.`);
  }

  /** Copies the blocks of the day before, e.g. the meals and the Morgenrunde of a camp. */
  function copyPreviousDay(tagIndex: number): void {
    const days = editable();
    const source = days[tagIndex - 1];
    const tag = days[tagIndex];
    const kopien = source.bloecke.map((block) =>
      mitId({ von: block.von, bis: block.bis, text: block.text })
    );
    tag.bloecke = [...tag.bloecke, ...kopien].slice(0, MAX_ZEITBLOECKE_PRO_TAG);
    say(`Ablauf von ${tagTitel(source.datum)} übernommen. Passe ihn jetzt an.`);
  }

  async function addDay(): Promise<void> {
    const days = editable();
    if (days.length >= MAX_ZEITPLAN_TAGE) return;
    const datum = days.length > 0 ? nextDay(days.at(-1)!.datum) : todayIso();
    days.push({ datum, bloecke: [] });
    say(`${tagTitel(datum)} hinzugefügt.`);
    await focusField(`tag-${datum}-neu`);
  }

  async function removeDay(tagIndex: number): Promise<void> {
    if (tage.length <= 1) return;
    const tag = editable()[tagIndex];
    const zeilen = !!quick[tag.datum]?.trim();
    const inhalt = [
      tag.bloecke.length > 0
        ? `${tag.bloecke.length} ${tag.bloecke.length === 1 ? 'Block' : 'Blöcken'}`
        : '',
      zeilen ? 'noch nicht übernommenen Zeilen' : '',
    ].filter(Boolean);
    if (
      inhalt.length > 0 &&
      !(await confirmAction({
        title: `${tagTitel(tag.datum)} entfernen?`,
        message: `${tagTitel(tag.datum)} mit ${inhalt.join(' und ')} aus dem Zeitplan entfernen?`,
        confirmLabel: 'Tag entfernen',
      }))
    )
      return;
    editable().splice(tagIndex, 1);
    delete quick[tag.datum];
    say(`${tagTitel(tag.datum)} entfernt.`);
  }

  function toggleQuick(datum: string): void {
    if (datum in quick) delete quick[datum];
    else {
      quick[datum] = '';
      void focusField(`tag-${datum}-zeilen`);
    }
  }

  async function applyQuick(tagIndex: number, datum: string): Promise<void> {
    const zeilen = (quick[datum] ?? '').split(/\r?\n/).filter((line) => line.trim() !== '');
    if (zeilen.length === 0) return;
    const tag = editable()[tagIndex];
    const { bloecke, bleiben, zuLang } = blockeAusZeilen(
      zeilen,
      Math.max(0, MAX_ZEITBLOECKE_PRO_TAG - tag.bloecke.length)
    );
    tag.bloecke.push(...bloecke.map(mitId));
    const taken = bloecke.length;
    if (bleiben.length === 0) {
      delete quick[datum];
      say(`${taken} ${taken === 1 ? 'Block' : 'Blöcke'} übernommen.`);
      await focusField(`tag-${datum}-neu`);
      return;
    }
    quick[datum] = bleiben.join('\n');
    const gruende = [
      zuLang > 0
        ? `${zuLang} ${zuLang === 1 ? 'Zeile ist' : 'Zeilen sind'} länger als ${MAX_ZEITBLOCK_TEXT} Zeichen; kürze sie`
        : '',
      bleiben.length > zuLang
        ? `an einen Tag passen höchstens ${MAX_ZEITBLOECKE_PRO_TAG} Blöcke`
        : '',
    ].filter(Boolean);
    say(
      `${taken} von ${zeilen.length} Blöcken übernommen. Die übrigen Zeilen stehen noch im Feld: ${gruende.join(', ')}.`,
      'warning'
    );
    await focusField(`tag-${datum}-zeilen`);
  }

  async function resetAll(): Promise<void> {
    if (
      !(await confirmAction({
        title: 'Kurzbeschreibung zurücksetzen?',
        message: `Zielsetzung und Zeitplan der Kurzbeschreibung zu „${event.title}“ löschen? Die Tage der Aktion bleiben.`,
        confirmLabel: 'Zurücksetzen',
      }))
    )
      return;
    resetZeitplan?.();
    session.kurzbeschreibung = { einleitung: '', tage: [] };
    zeitplanZeilen[event.id] = {};
    say('Kurzbeschreibung zurückgesetzt.');
  }

  async function exportPdf(): Promise<void> {
    pdfError = null;
    if (!filled) {
      pdfError = 'Trage zuerst die Zielsetzung oder einen Block im Zeitplan ein.';
      return;
    }
    pdfBusy = true;
    try {
      await downloadKurzbeschreibung(() => ({ event, kurz, tage }));
    } catch {
      pdfError = 'Das PDF konnte nicht erstellt werden. Deine Eingaben bleiben erhalten.';
    } finally {
      pdfBusy = false;
    }
  }

  const drag = new BlockDrag((from, to) => {
    if (dropBlock(editable(), from, to)) notice = null;
    else say(`An einen Tag passen höchstens ${MAX_ZEITBLOECKE_PRO_TAG} Blöcke.`, 'warning');
  });

  function onTextKey(event: KeyboardEvent, tagIndex: number, index: number): void {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    void addBlock(tagIndex, index);
  }
</script>

<div class="space-y-6">
  <KurzbeschreibungKopf
    einleitung={kurz.einleitung}
    zuruecksetzbar={filled || kurz.tage.length > 0}
    {pdfBusy}
    {pdfError}
    oneinleitung={(value) => (session.kurzbeschreibung.einleitung = value)}
    onreset={resetAll}
    onpdf={exportPdf}
  />

  <section aria-labelledby="zeitplan-titel" class="surface p-4 sm:p-6">
    <ZeitplanUebernehmen
      {abrechnung}
      {session}
      zeilen={quick}
      {blockCount}
      {say}
      onstart={() => {
        notice = null;
        deleted = null;
      }}
      bind:reset={resetZeitplan}
    />
    {#if notice}
      <StatusNotice class="mt-3" kind={notice.kind} message={notice.text} popup />
    {/if}
    {#if deleted}
      <p role="status" class="mt-3 flex flex-wrap items-center gap-2 text-sm text-neutral-700">
        <span>„{deleted.block.text || 'Block'}“ gelöscht.</span>
        <ActionButton variant="secondary" onclick={undoDelete}>Rückgängig</ActionButton>
      </p>
    {/if}

    {#if tage.length === 0}
      <p class="mt-4 text-sm text-neutral-700">
        Diese Aktion hat noch kein Datum in CampFlow. Füge die Tage des Zeitplans selbst hinzu.
      </p>
    {/if}

    <div class="mt-4 space-y-4">
      {#each tage as tag, tagIndex (tag.datum)}
        {@const vortag = tagIndex > 0 ? tage[tagIndex - 1] : null}
        <section
          aria-labelledby={`tag-${tag.datum}-titel`}
          class="rounded-sm border border-neutral-300 p-3 sm:p-4"
        >
          <h3 id={`tag-${tag.datum}-titel`} class="font-semibold text-brand-900">
            {tagTitel(tag.datum)}
            {#if aktionsTage.size > 0 && !aktionsTage.has(tag.datum)}
              <span class="ml-1 text-xs font-normal text-warning">außerhalb der Aktion</span>
            {/if}
          </h3>

          <ul
            class="mt-2 space-y-2 {drag.dragged && tag.bloecke.length === 0
              ? 'min-h-11 rounded-sm border-2 border-dashed'
              : ''} {drag.dropAt?.tagIndex === tagIndex && tag.bloecke.length === 0
              ? 'border-brand-900'
              : 'border-neutral-300'}"
            aria-label={`Blöcke am ${tagTitel(tag.datum)}`}
            ondragover={(e) => {
              if (!drag.dragged || e.target !== e.currentTarget) return;
              e.preventDefault();
              drag.dropAt = { tagIndex, index: tag.bloecke.length };
            }}
            ondrop={drag.onDrop}
          >
            {#each tag.bloecke as block, index (block.id)}
              <ZeitplanBlockZeile
                {block}
                {tagIndex}
                {index}
                anzahl={tag.bloecke.length}
                first={tagIndex === 0 && index === 0}
                last={tagIndex === tage.length - 1 && index === tag.bloecke.length - 1}
                {vortag}
                nachtag={tage[tagIndex + 1]}
                dragging={drag.dragged?.id === block.id}
                dropBefore={drag.dropAt?.tagIndex === tagIndex && drag.dropAt.index === index}
                dropAfter={drag.dropAt?.tagIndex === tagIndex &&
                  drag.dropAt.index === tag.bloecke.length &&
                  index === tag.bloecke.length - 1}
                {setField}
                {move}
                {remove}
                onDragStart={drag.onDragStart}
                onDragOver={drag.onDragOver}
                onDrop={drag.onDrop}
                endDrag={drag.endDrag}
                {onTextKey}
              />
            {/each}
          </ul>

          <ZeitplanTagAktionen
            {tag}
            {vortag}
            tageAnzahl={tage.length}
            zeilen={tag.datum in quick ? quick[tag.datum] : undefined}
            onzeilen={(text) => (quick[tag.datum] = text)}
            onaddblock={() => addBlock(tagIndex)}
            ontoggle={() => toggleQuick(tag.datum)}
            onapply={() => applyQuick(tagIndex, tag.datum)}
            onsort={() => sortDay(tagIndex)}
            oncopy={() => copyPreviousDay(tagIndex)}
            onremove={() => removeDay(tagIndex)}
          />
        </section>
      {/each}
    </div>

    {#if tage.length < MAX_ZEITPLAN_TAGE}
      <ActionButton class="mt-4" variant="secondary" onclick={addDay}>
        Tag hinzufügen{tage.length > 0 ? `: ${tagTitel(nextDay(tage.at(-1)!.datum))}` : ''}
      </ActionButton>
    {/if}
  </section>
</div>
