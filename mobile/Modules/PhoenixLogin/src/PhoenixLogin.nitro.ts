import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/PhoenixLogin'

@iOS({ language: 'swift', implementation: { className: 'HybridPhoenixLogin' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridPhoenixLogin' } })
export declare class PhoenixLogin extends HybridObject {
  public constructor()
  signIn(url: string, callbackUrl: string): Promise<string>
}
