import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/PhoenixAppearance'

@iOS({ language: 'swift', implementation: { className: 'HybridPhoenixAppearance' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridPhoenixAppearance' } })
export declare class PhoenixAppearance extends HybridObject {
  public constructor()
  manufacturer(): string
  preference(): string
  setPreference(value: string): void
}
