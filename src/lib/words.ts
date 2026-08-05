export function extractEnglishWord(value: string): string | null {
  const match = value.match(/[A-Za-z]+(?:['\u2019][A-Za-z]+)*/)
  return match?.[0] || null
}
