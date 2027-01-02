import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/PhoenixAppearance'

@iOS({ language: 'swift', implementation: { className: 'HybridPhoenixAppearance' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridPhoenixAppearance' } })
export declare class PhoenixAppearance extends HybridObject {
  public constructor()
  /** Page color behind the floating One UI tab bar, or `undefined` for the docked Material bar. Android only. */
  floatingTabBarPage: number | undefined
  manufacturer(): string
  preference(): string
  setPreference(value: string): void
}
