import type { Modules } from '../model';
import { blog } from './blog';
import { mail } from './mail';
import { protocols } from './protocols';
import { downloads, editorial, faq } from './public-content';
import { reports } from './reports';
import { votes } from './votes';

export function office(userId: string, login?: string): Modules {
  return {
    protokolle: () => protocols(login),
    abstimmungen: votes,
    email: mail,
    redaktion: editorial,
    blog: () => blog(userId),
    downloads,
    'fragen-und-antworten': faq,
    problemmeldungen: reports,
  };
}
