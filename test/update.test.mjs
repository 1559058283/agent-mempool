import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

test('reject invalid release before any download',()=>{
  assert.equal(spawnSync('bash',['scripts/update.sh','--help']).status,2)
})
for(const success of [false,true]) test('bundle swap '+(success?'success':'rollback'),t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'upgrade-'))
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
  const app=path.join(home,'Mempool Community.app'),stage=path.join(home,'stage')
  fs.mkdirSync(path.join(app,'Contents'),{recursive:true})
  fs.writeFileSync(path.join(app,'version'),'old')
  fs.mkdirSync(stage);fs.writeFileSync(path.join(stage,'version'),'new')
  const result=spawnSync('bash',['-c',`source scripts/swap.sh
    plutil(){ echo org.mempool.community; }
    start_checked(){ return ${success?0:1}; }
    swap_app "$1" "$2"`,'test',app,stage])
  assert.equal(result.status,success?0:1)
  assert.equal(fs.readFileSync(path.join(app,'version'),'utf8'),success?'new':'old')
  assert.ok(!fs.readdirSync(home).some(name=>name.startsWith('.mempool-previous.')))
  assert.ok(!fs.existsSync(path.join(home,'.mempool-update.lock')))
})

test('release redirect avoids REST, rejects other hosts and reports fallback errors',t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'check-release-'))
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
  fs.writeFileSync(path.join(tmp,'curl'),`#!/bin/bash
case "$*" in
  *raw.githubusercontent.com*)
    [[ "$MODE" == manifest ]] || exit 7
    while (( $# ));do if [[ "$1" == -o ]];then echo v1.9.5 > "$2"; exit 0;fi;shift;done;;
  *api.github.com*)
    while (( $# )); do
      case "$1" in -D) headers=$2;; -o) body=$2;; esac
      shift
    done
    touch "$TMPROOT/api"
    case "$MODE" in
      manifest) echo 429;;
      quota) printf 'x-ratelimit-remaining: 0\\r\\nx-ratelimit-reset: 1999999999\\r\\n' > "$headers"; echo 403;;
      forbidden) touch "$headers";echo 403;;
      timeout) exit 28;;
      dns) exit 6;;
      bad) echo '{"tag_name":"v2.0.0-beta"}' > "$body";echo 200;;
      *) echo '{"tag_name":"v2.0.1"}' > "$body";echo 200;;
    esac;;
  *) echo "302 https://$HOSTNAME_TEST/1559058283/agent-mempool/releases/tag/v1.2.3";;
esac\n`,{mode:0o700})
  function check(mode,host='example.org'){
    return spawnSync('bash',['scripts/update.sh','--check'],{encoding:'utf8',env:{...process.env,PATH:tmp+':'+process.env.PATH,TMPROOT:tmp,HOSTNAME_TEST:host,MODE:mode}})
  }
  assert.equal(check('normal','github.com').stdout.trim(),'v1.2.3')
  assert.equal(fs.existsSync(path.join(tmp,'api')),false)
  assert.equal(check('normal').stdout.trim(),'v2.0.1')
  assert.equal(check('manifest').stdout.trim(),'v1.9.5')
  assert.equal(check('quota').stdout.trim(),'1999999999')
  for(const [mode,status] of Object.entries({dns:16,timeout:17,quota:19,forbidden:20,bad:21}))
    assert.equal(check(mode).status,status,mode)
})

test('download from codeload or Git fallback only installs matching versions',t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'release-download-'))
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
  const src=path.join(tmp,'agent-mempool-1.2.3')
  fs.mkdirSync(src)
  fs.writeFileSync(path.join(src,'package.json'),'{"version":"1.2.3"}')
  fs.writeFileSync(path.join(src,'install.sh'),'echo "$1"')
  for(const [name,script] of Object.entries({
    curl:'[[ "$MODE" == archive ]] || exit 28; tar -czf "$8" -C "$TMPROOT" agent-mempool-1.2.3',
    git:'[[ "$MODE" != offline ]] || exit 1; cp -R "$TMPROOT/agent-mempool-1.2.3" "${!#}"'
  }))fs.writeFileSync(path.join(tmp,name),'#!/bin/bash\n'+script+'\n',{mode:0o700})
  function run(mode,tag='v1.2.3'){
    return spawnSync('bash',['scripts/update.sh',tag],{encoding:'utf8',env:{...process.env,PATH:tmp+':'+process.env.PATH,TMPROOT:tmp,MODE:mode}})
  }
  for(const mode of ['archive','fallback'])assert.equal(run(mode).stdout.trim(),'--upgrade')
  assert.equal(run('offline').status,22)
  assert.equal(run('fallback','v1.2.4').status,3)
})

test('Mac and Windows advertise the same downloadable version as the installer',()=>{
  const read=file=>fs.readFileSync(file,'utf8').trim()
  const {version}=JSON.parse(read('package.json'))
  const lock=JSON.parse(read('package-lock.json'))
  assert.match(version,/^\d+\.\d+\.\d+$/)
  assert.equal(lock.version,version)
  assert.equal(lock.packages[''].version,version)
  assert.equal(read('release.txt'),'v'+version)
  assert.equal(read('windows/version.txt'),version)
  for(const suffix of ['', 'Windows-Preview-']){
    const url='/releases/download/v'+version+'/Mempool-'+suffix+version+'.zip'
    assert.ok(read('README.md').includes(url))
    if(suffix)assert.ok(read('windows/README.md').includes(url))
  }
})
