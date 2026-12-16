'use client'

import Editor, { loader } from '@monaco-editor/react'
import { useI18n } from '@/components/panel/i18n-provider'

// Monaco di-serve lokal dari public/monaco (tanpa CDN).
loader.config({ paths: { vs: '/monaco/vs' } })

interface Props {
  value: string
  language: string
  onChange: (value: string) => void
  readOnly?: boolean
}

export function CodeEditor({ value, language, onChange, readOnly }: Props) {
  const { t } = useI18n()
  return (
    <Editor
      height="100%"
      language={language}
      value={value}
      onChange={(v) => onChange(v ?? '')}
      theme="vs-dark"
      loading={
        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
          {t('editor.loading')}
        </div>
      }
      options={{
        readOnly,
        minimap: { enabled: false },
        fontSize: 13,
        scrollBeyondLastLine: false,
        automaticLayout: true,
        tabSize: 2,
        wordWrap: 'on'
      }}
    />
  )
}
