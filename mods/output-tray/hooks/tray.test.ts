import { test, expect } from 'claude-code/testing'

import { explorerArgs, folderOf, record, revive, writtenPath, MAX_ENTRIES } from './tray'

test('every file-writing tool is covered, others are not', () => {
  expect(writtenPath({ tool: 'Write', file_path: 'C:/work/b.md' })).toBe('C:/work/b.md')
  expect(writtenPath({ tool: 'Edit', file_path: 'C:/work/b.md' })).toBe('C:/work/b.md')
  expect(writtenPath({ tool: 'MultiEdit', file_path: 'C:/work/b.md' })).toBe('C:/work/b.md')
  expect(writtenPath({ tool: 'NotebookEdit', notebook_path: 'C:/work/n.ipynb' })).toBe('C:/work/n.ipynb')
  expect(writtenPath({ tool: 'Read', file_path: 'C:/work/b.md' })).toBeNull()
  expect(writtenPath({ tool: 'Bash', command: 'cp a b' })).toBeNull()
  expect(writtenPath({ tool: 'Write', file_path: '   ' })).toBeNull()
})

test('new vs edited, repeats collapse, newest first', () => {
  let list = record([], 'C:/work/new.md', false, 1)
  list = record(list, 'C:/work/old.md', true, 2)
  list = record(list, 'c:\\WORK\\NEW.md', true, 3) // same file, other slashes and case
  expect(list.length).toBe(2)
  expect(list[0]!.kind).toBe('new') // created this chat, stays 'new'
  expect(list[0]!.edits).toBe(2)
  expect(list[1]!.kind).toBe('edited')
})

test('list is capped', () => {
  let list: ReturnType<typeof record> = []
  for (let i = 0; i < MAX_ENTRIES + 5; i++) list = record(list, `C:/code/${i}.md`, false, i)
  expect(list.length).toBe(MAX_ENTRIES)
  expect(list[0]!.path).toBe(`C:/code/${MAX_ENTRIES + 4}.md`)
})

test('a broken save file is dropped safely', () => {
  expect(revive('nope')).toEqual([])
  expect(revive([{ path: 1 }, null]).length).toBe(0)
  expect(revive([{ path: 'a', key: 'a', kind: 'new', edits: 1, lastAt: 1 }]).length).toBe(1)
})

test('folder and Explorer arguments', () => {
  expect(folderOf('C:/work/b/c.md')).toBe('C:/work/b')
  expect(explorerArgs('C:/work/b.md')).toEqual(['explorer.exe', '/select,C:\\work\\b.md'])
})
