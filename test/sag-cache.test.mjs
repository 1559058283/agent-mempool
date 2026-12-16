import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const python=path.join(os.homedir(),'.local/share/agent-mempool/sag2-v1/venv/bin/python')
const adapter=fileURLToPath(new URL('../integrations/sag2/search.py',import.meta.url))
test('SAG2 persistent index: reuse, delta, order, duplicates, corruption and isolation',{skip:!fs.existsSync(python)},t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'sag-cache-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const cache=path.join(root,'private'),db=path.join(cache,'index.sqlite')
  const script=String.raw`
import asyncio, importlib.util, json, sys, sqlite3, os, fcntl
from pathlib import Path
file,folder=sys.argv[1:3]
spec=importlib.util.spec_from_file_location('adapter',file)
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
a=dict(title='One',text='AmberFox red')
b=dict(title='Two',text='BlueQuartz silver')
c=dict(title='Three',text='AzurePalm green')
path=Path(folder)/'index.sqlite'
def search(docs,term,cache=True):
    sys.argv=[file,'--cache',folder] if cache else [file]
    return asyncio.run(m.main(dict(query=term,top=5,documents=docs)))
expected=search([a,b],'BlueQuartz',False)
assert not path.exists() and expected[0]['index']==1
assert search([a,b],'BlueQuartz')==expected
db=sqlite3.connect(path)
db.execute("CREATE TRIGGER keep BEFORE DELETE ON chunks WHEN old.title='Two' BEGIN SELECT raise(ABORT,'rewritten'); END")
db.commit()
before=path.stat().st_mtime_ns
assert search([b,a],'BlueQuartz')[0]['index']==0
assert path.stat().st_mtime_ns==before
assert search([c,b,b],'BlueQuartz')[0]['index']==1
assert db.execute("SELECT count(*) FROM manifest").fetchone()[0]==2
assert db.execute("SELECT count(*) FROM chunk_fts WHERE chunk_fts MATCH 'amberfox'").fetchone()[0]==0
assert db.execute("SELECT count(*) FROM chunks WHERE title='Three'").fetchone()[0]==1
assert search([dict(a,text='ChangedKey'),b],'ChangedKey')[0]['index']==0
assert not search([b],'ChangedKey')
assert db.execute('SELECT count(*) FROM manifest').fetchone()[0]==1
assert db.execute("SELECT count(*) FROM chunks WHERE full_doc<>''").fetchone()[0]==0
db.close()
fd=os.open(folder,os.O_RDONLY)
fcntl.flock(fd,fcntl.LOCK_EX)
assert search([c],'AzurePalm')[0]['index']==0
os.close(fd)
assert sqlite3.connect(path).execute('SELECT title FROM chunks').fetchone()[0]=='Two'
path.write_bytes(b'broken')
assert search([a],'AmberFox')[0]['index']==0
assert path.read_bytes().startswith(b'SQLite format')
path.unlink()
target=path.parent/'protected'
target.write_bytes(b'untouched')
path.symlink_to(target)
assert search([b],'BlueQuartz')[0]['index']==0
assert target.read_bytes()==b'untouched'
path.unlink()
assert search([c],'AzurePalm')[0]['index']==0
`
  execFileSync(python,['-I','-c',script,adapter,cache],{timeout:60000})
  assert.equal(fs.statSync(db).mode&0o777,0o600)
  assert.equal(fs.statSync(cache).mode&0o777,0o700)
})
