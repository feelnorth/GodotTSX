"use strict";
// Read-only COFF symbol lookup for the captured release DLL crash PC.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"../..");
const pattern=Buffer.from("0fb6410ba8030f84b60000000fb6510ac1e2054989c84929d0","hex");
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)):e.name.endsWith(".obj")?[path.join(dir,e.name)]:[]);}
function inspect(b,file){
 let at=b.indexOf(pattern);if(at<0)return;
 const n=b.readUInt16LE(2),sym=b.readUInt32LE(8),cnt=b.readUInt32LE(12),str=sym+cnt*18,so=20+b.readUInt16LE(16);
 function name(o){if(b.readUInt32LE(o)!==0)return b.toString("utf8",o,o+8).replace(/\0.*$/,"");const s=str+b.readUInt32LE(o+4);return b.toString("utf8",s,b.indexOf(0,s));}
 for(let i=0;i<n;i++){
  const o=so+i*40,raw=b.readUInt32LE(o+20),len=b.readUInt32LE(o+16);if(at<raw||at>=raw+len)continue;
  const symbols=[];for(let j=0;j<cnt;){const s=sym+j*18;if(b.readInt16LE(s+12)===i+1)symbols.push({name:name(s),offset:b.readUInt32LE(s+8)});j+=1+b[s+17];}
  console.log(JSON.stringify({file,section:i+1,offset:at-raw,length:len,symbols},null,2));
 }
}
for(const file of files(path.join(root,".tools/o/windows/template_release/x86_64/v8-speed-test-probes/config-662245e0b9add3ff")))inspect(fs.readFileSync(file),path.relative(root,file));
for(const file of [".tools/godot-cpp/bin/libgodot-cpp.windows.template_release.x86_64.lib", ".third_party_cache/puerts-backend-v8/v8_13.6.233.17/Lib/Win64/wee8.lib"]){
 const lib=fs.readFileSync(path.join(root,file));let longs=null;
 for(let off=8;off+60<=lib.length;){const h=lib.toString("ascii",off,off+60),size=Number(h.slice(48,58)),body=lib.subarray(off+60,off+60+size);let name=h.slice(0,16).trim();
  if(name==="//")longs=body;
  else if(name!=="/"&&body.indexOf(pattern)>=0){if(/^\/[0-9]+$/.test(name)&&longs){const at=Number(name.slice(1));name=longs.toString("utf8",at,longs.indexOf(0,at));}inspect(body,file+":"+name);}
  off+=60+size+(size%2);
 }
}
