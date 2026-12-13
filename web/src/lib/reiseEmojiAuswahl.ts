import { REISE_EMOJIS } from '../../../api/lib/reisetagebuch-model';

/** The emojis offered to react with in the Reisetagebuch; any other can be typed. */
export interface EmojiGruppe {
  name: string;
  emojis: readonly string[];
}

export const EMOJI_GRUPPEN: readonly EmojiGruppe[] = [
  { name: 'Beliebt', emojis: REISE_EMOJIS },
  {
    name: 'Gesichter',
    emojis: ['😀', '😍', '🥰', '😎', '🤩', '🥳', '😅', '🤗', '😴', '🤯', '🥺', '😬'],
  },
  { name: 'Hände', emojis: ['👏', '🙌', '💪', '🙏', '👋', '🤝', '✌️', '🤞'] },
  {
    name: 'Draußen',
    emojis: ['⛺', '🏕️', '🌲', '🏔️', '🌄', '🌊', '☀️', '🌧️', '❄️', '🌈', '⭐', '🦊'],
  },
  { name: 'Essen', emojis: ['🍕', '🍝', '🥘', '🍫', '☕', '🍦', '🥨', '🍉'] },
  { name: 'Unterwegs', emojis: ['🚌', '🚆', '✈️', '🚲', '🥾', '🎒', '🧭', '🗺️', '🛶', '⛵'] },
  { name: 'Sonst', emojis: ['⚜️', '🎉', '💯', '🎶', '📸', '🏆', '🎂', '💙'] },
];
