import type { LogoId } from '@shared/types'
import logo1 from './assets/logos/logo1.png'
import logo2 from './assets/logos/logo2.png'
import logo3 from './assets/logos/logo3.png'
import logo4 from './assets/logos/logo4.png'
import mark1 from './assets/logos/mark1.png'
import mark2 from './assets/logos/mark2.png'
import mark3 from './assets/logos/mark3.png'
import mark4 from './assets/logos/mark4.png'
import { useApp } from './store'

/** Full logo (symbol + "AbyssCode") and the symbol alone, for each of the 4 designs. */
export const LOGOS: Record<LogoId, { full: string; mark: string }> = {
  1: { full: logo1, mark: mark1 },
  2: { full: logo2, mark: mark2 },
  3: { full: logo3, mark: mark3 },
  4: { full: logo4, mark: mark4 },
}

export function useLogo(): { full: string; mark: string } {
  const id = useApp(state => state.settings?.logo ?? 1)
  return LOGOS[id]
}
