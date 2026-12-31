#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ "$#" = 0 ]; then sh "$0" macos/CapsuleKit.swift; sh "$0" macos/Options.swift; sh "$0" macos/PanelStream.swift; sh "$0" macos/TaskInbox.swift; sh "$0" macos/TeamNodes.swift; sh "$0" macos/RouteSettings.swift; sh "$0" macos/Workbench.swift; fi
node --input-type=module - "$@" <<'JS'
import {readFileSync} from 'node:fs'
const file=process.argv[2] || 'macos/MempoolPopover.swift'
const code=readFileSync(file,'utf8').replace(/\/\*[\s\S]*?\*\//g,s=>s.replace(/[^\n]/g,' ')).replace(/\/\/.*$/gm,'')
const tokens=readFileSync('macos/DesignTokens.swift','utf8')
const checks=[
  ['size',/\bsize\s*:\s*(-?(?:\d+(?:\.\d+)?|\.\d+))/g],
  ['cornerRadius',/\bcornerRadius\s*:\s*(-?(?:\d+(?:\.\d+)?|\.\d+))/g],
  ['opacity',/\bopacity\s*\(\s*(-?(?:\d+(?:\.\d+)?|\.\d+))/g],
  ['spacing',/\b(?:spacing\s*:|padding\s*\(\s*(?:\.\w+\s*,)?|lineSpacing\s*\()\s*(-?(?:[1-9]\d*(?:\.\d+)?|0?\.\d+))/g],
]
for(const [name,re] of checks){
 const hits=[...code.matchAll(re)]
 console.log(name+' · '+hits.length+' literals · '+new Set(hits.map(x=>x[1])).size+' values')
 if(process.argv[3]==='--report')continue
 for(const x of hits){
  console.error(file+':'+code.slice(0,x.index).split('\n').length+' use Design tokens for '+x[0])
  process.exitCode=1
 }
}
if(process.argv[3]!=='--report'){
 for(const hit of code.matchAll(/\bopacity\s*\(([^()\n]*)\)/g)){
  if(/[?:]\s*\.?\d|[*/+-]\s*\d/.test(hit[1]))throw Error('Opacity must reference Design tokens: '+hit[0])
 }
 if(/\.font\(\.(?:system|caption|title|body|headline)|\.cornerRadius\(\s*[\d.]/.test(code))throw Error('Use Design font and radius tokens')
}
if(!tokens.includes('enum Design')||[...tokens.matchAll(/Font\.system\(size:\s*([\d.]+)/g)].some(m=>![11,13,15,22].includes(+m[1])))throw Error('Invalid Design typography')
JS
