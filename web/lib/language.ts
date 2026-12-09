/** Bahasa Monaco dari ekstensi file (client-safe, tanpa dependensi Node). */
const EXT_LANGUAGE: Record<string, string> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  json: 'json',
  md: 'markdown',
  css: 'css',
  scss: 'scss',
  html: 'html',
  xml: 'xml',
  yaml: 'yaml',
  yml: 'yaml',
  py: 'python',
  sh: 'shell',
  bash: 'shell',
  sql: 'sql',
  rs: 'rust',
  go: 'go',
  java: 'java',
  php: 'php',
  rb: 'ruby',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  hpp: 'cpp',
  toml: 'ini',
  ini: 'ini',
  env: 'ini',
  dockerfile: 'dockerfile',
  txt: 'plaintext',
  log: 'plaintext'
}

export function languageFromPath(path: string): string {
  const name = path.split('/').pop()?.toLowerCase() ?? ''
  if (name === 'dockerfile') return 'dockerfile'
  if (name === '.env' || name.startsWith('.env.')) return 'ini'
  const ext = name.includes('.') ? name.split('.').pop()! : ''
  return EXT_LANGUAGE[ext] ?? 'plaintext'
}
