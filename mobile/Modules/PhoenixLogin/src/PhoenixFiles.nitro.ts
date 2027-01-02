import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/PhoenixFiles'

@iOS({ language: 'swift', implementation: { className: 'HybridPhoenixFiles' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridPhoenixFiles' } })
export declare class PhoenixFiles extends HybridObject {
  public constructor()
  pickImage(): Promise<string>
  pickFile(): Promise<string>
  saveFile(name: string, mime: string, base64: string): Promise<boolean>
}
