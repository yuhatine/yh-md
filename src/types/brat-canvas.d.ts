/**
 * Tipe minimal untuk brat-canvas (paket tanpa deklarasi tipe).
 * Hanya bagian yang dipakai Yh-MD.
 */

declare module 'brat-canvas' {
  export interface BratTextSpan {
    text: string
    color?: string
    font?: string
  }

  export interface BratImageOptions {
    theme?: string
    emojiStyle?: 'apple' | 'google' | 'twitter' | 'joypixels' | 'blob'
    debugMode?: boolean
    W?: number
    H?: number
    BOX_W?: number
    BOX_H?: number
    BOX_PAD?: number
    LINE_H?: number
    FS_MIN?: number
    FS_MAX?: number
    FIXED_FS?: number
    MAX_CHARS?: number
    C_BG?: string
    C_BOX?: string
    C_TEXT?: string
    BLUR?: number
    FONT_NAME?: string
    FONT_WEIGHT?: string | number
    fontPaths?: string[]
    ALIGN?: 'left' | 'center' | 'justify'
    VALIGN?: 'top' | 'center'
    CASE?: 'none' | 'upper'
    [key: string]: unknown
  }

  export function bratGen(text: string | BratTextSpan[], options?: BratImageOptions): Promise<Buffer>
  export function registerEmoji(char: string, source: unknown): void
}

declare module 'brat-canvas/video' {
  import type { BratImageOptions, BratTextSpan } from 'brat-canvas'

  export interface BratVideoLyric {
    maxWordPerLayer?: number
    frameDuration?: number
    lastFrameDuration?: number
    bpm?: number
    tempo?: number[]
    timestamps?: number[]
  }

  export interface BratVideoOptions {
    outputFormat?: 'mp4' | 'webm' | 'gif'
    fast_progress?: boolean
    debugMode?: boolean
    fps?: number
    maxWidth?: number | null
    theme?: string
    brat?: BratImageOptions
    lyric?: BratVideoLyric
    onProgress?: (data: { current: number; total: number; text: string }) => void
    signal?: AbortSignal
    [key: string]: unknown
  }

  export function bratVid(text: string | BratTextSpan[], options?: BratVideoOptions): Promise<Buffer>
}
