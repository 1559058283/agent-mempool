import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

test('会话书签只推荐用户发过的链接，确认后收录且不重复',async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mem-bookmarks'))
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
  process.env.MEMPOOL_HOME=tmp
  const {suggestBookmarks,saveBookmark,bookmarks}=await import('../dist/bookmarks.js')
  const dir=path.join(tmp,'archive','sample')
  fs.mkdirSync(dir,{recursive:true})
  fs.writeFileSync(path.join(dir,'chat.md'),'用户：参考 [测试看板](https://example.org/board)\nhttps://example.org/sign?token=hidden\n助手：https://example.org/assistant\n用户：https://example.org/board')
  const expected=[{title:'测试看板',url:'https://example.org/board'}]
  assert.deepEqual(await suggestBookmarks(),expected)
  assert.deepEqual(bookmarks(),[])
  await saveBookmark('测试看板',expected[0].url)
  await saveBookmark('重复',expected[0].url)
  assert.deepEqual(bookmarks(),expected)
  assert.deepEqual(await suggestBookmarks(),[])
  await assert.rejects(saveBookmark('bad','https://user:pass@example.org/'))
})
