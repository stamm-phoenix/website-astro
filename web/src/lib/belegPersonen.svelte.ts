import {
  ladePersonen,
  personenLaedt,
  protokollEditorPersonen,
} from './protokollEditorPersonen.svelte';

/**
 * The names to suggest for an Auslage of someone else: the leaders and the active people of the
 * module „Personen“, as the minutes offer them. Loaded once per page; without them names are typed.
 */
export const belegPersonen: { readonly names: string[]; readonly loading: boolean } = {
  get names() {
    const names = (protokollEditorPersonen()?.personen ?? []).map((person) => person.name);
    return names.filter((name, index) => names.indexOf(name) === index);
  },
  get loading() {
    return personenLaedt();
  },
};

/** Only suggestions: a failed or incomplete answer is asked again next time. */
export const fetchBelegPersonen = ladePersonen;
