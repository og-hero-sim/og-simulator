#!/bin/bash
# Parallel bench score: pscore.sh <dir> [-v]  (4 shards)
dir=$1; shift
tmp=$(mktemp -d)
for k in 0 1 2 3; do SHARD=$k/4 npx tsx tools/screenshot-bench/score.ts $dir -full.png "$@" > $tmp/$k.txt 2>&1 & done
wait
grep -h -v '^JSON' $tmp/*.txt
grep -h '^JSON' $tmp/*.txt | sed 's/^JSON//' | node -e '
const rows=require("fs").readFileSync(0,"utf8").trim().split("\n").map(JSON.parse);
const s=k=>rows.reduce((a,r)=>a+r[k],0); const c=new Map();
for(const r of rows) for(const [k,v] of r.conf) c.set(k,(c.get(k)||0)+v);
const tot=s("tot"),ex=s("exact");
console.log(`TOTAL ${tot} items: exact ${ex} (${(100*ex/tot).toFixed(1)}%), id-only ${s("idOnly")}, junk ${s("junk")}, grid fails ${s("gridFail")}`);
console.log([...c].sort((a,b)=>b[1]-a[1]).slice(0,12).map(([k,v])=>v+"× "+k).join("\n"));'
rm -rf $tmp
