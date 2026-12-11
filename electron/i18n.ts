import { getSettings } from './settings'

/** Pick the Spanish or the English text, following the interface language. */
export function tr(es: string, en: string): string {
  return getSettings().language === 'es' ? es : en
}
