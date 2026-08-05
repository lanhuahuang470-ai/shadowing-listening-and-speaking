import test from 'node:test'
import assert from 'node:assert/strict'
import { extractEnglishWord } from '../src/lib/words.ts'

test('extracts an English word while removing surrounding punctuation', () => {
  assert.equal(extractEnglishWord('"shadowing,"'), 'shadowing')
  assert.equal(extractEnglishWord("don't"), "don't")
  assert.equal(extractEnglishWord('—'), null)
})
