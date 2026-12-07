"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"../..");
const dll=fs.readFileSync(path.join(root,".generated-checks/engine-object-host-arena-runs/168656-1793365171239/project/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"));
const pe=dll.readUInt32LE(0x3c),optional=pe+24,sec=optional+dll.readUInt16LE(pe+20),sections=[];
for(let i=0;i<dll.readUInt16LE(pe+6);i++){const o=sec+i*40;sections.push({va:dll.readUInt32LE(o+12),raw:dll.readUInt32LE(o+20),size:dll.readUInt32LE(o+16)});}
function raw(rva){const s=sections.find(s=>rva>=s.va&&rva<s.va+s.size);assert.ok(s,rva.toString(16));return s.raw+rva-s.va;}
const pdata=raw(dll.readUInt32LE(optional+112+3*8)),plen=dll.readUInt32LE(optional+112+3*8+4);
const targets=[0x74255,0x3032574,0x2cac86d,0xf6a999,0xf2f0e4,0xf37703,0x306e211].map(pc=>{
 for(let at=pdata;at<pdata+plen;at+=12){const start=dll.readUInt32LE(at),end=dll.readUInt32LE(at+4);if(pc>=start&&pc<end)return {pc,start,end,code:dll.subarray(raw(start),raw(start)+end-start),matches:[]};}
 throw Error("no unwind: "+pc.toString(16));
});
function inspect(b,file){
 if(b.length<56)return;const big=b.readUInt16LE(0)===0&&b.readUInt16LE(2)===0xffff;
 if(big&&b.readUInt16LE(4)<2)return;
 const n=big?b.readUInt32LE(44):b.readUInt16LE(2),sym=big?b.readUInt32LE(48):b.readUInt32LE(8),cnt=big?b.readUInt32LE(52):b.readUInt32LE(12),stride=big?20:18,str=sym+cnt*stride,so=big?56:20+b.readUInt16LE(16);
 if(so+n*40>b.length||str>b.length)return;
 function name(o){if(b.readUInt32LE(o)!==0)return b.toString("utf8",o,o+8).replace(/\0.*$/,"");const s=str+b.readUInt32LE(o+4);return b.toString("utf8",s,b.indexOf(0,s));}
 for(let i=0;i<n;i++){
  const o=so+i*40,len=b.readUInt32LE(o+16),off=b.readUInt32LE(o+20),rel=b.readUInt32LE(o+24),rc=b.readUInt16LE(o+32),flags=b.readUInt32LE(o+36);
  if(!(flags&0x20)||off+len>b.length)continue;
  for(const t of targets){if(len!==t.code.length)continue;
   const skip=new Set();for(let j=0;j<rc;j++){const r=rel+j*10,p=b.readUInt32LE(r),type=b.readUInt16LE(r+8);for(let k=0;k<(type===1?8:4);k++)skip.add(p+k);}
   let same=true;for(let j=0;j<len;j++)if(!skip.has(j)&&b[off+j]!==t.code[j]){same=false;break;}if(!same)continue;
   const symbols=[];for(let j=0;j<cnt;){const s=sym+j*stride,sn=big?b.readInt32LE(s+12):b.readInt16LE(s+12);if(sn===i+1)symbols.push({name:name(s),offset:b.readUInt32LE(s+8)});j+=1+b[s+stride-1];}
   t.matches.push({file,section:i+1,symbols,relocations:rc});
  }
 }
}
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)):e.name.endsWith(".obj")?[path.join(dir,e.name)]:[]);}
for(const file of files(path.join(root,".tools/o/windows/template_release/x86_64/v8-speed-test-probes/config-662245e0b9add3ff")))inspect(fs.readFileSync(file),path.relative(root,file));
for(const file of [".tools/godot-cpp/bin/libgodot-cpp.windows.template_release.x86_64.lib", ".third_party_cache/puerts-backend-v8/v8_13.6.233.17/Lib/Win64/wee8.lib"]){
 const lib=fs.readFileSync(path.join(root,file));let longs=null;
 for(let off=8;off+60<=lib.length;){const h=lib.toString("ascii",off,off+60),size=Number(h.slice(48,58)),body=lib.subarray(off+60,off+60+size);let name=h.slice(0,16).trim();
  if(name==="//")longs=body;
  else if(name!=="/"){if(/^\/[0-9]+$/.test(name)&&longs){const at=Number(name.slice(1));name=longs.toString("utf8",at,longs.indexOf(0,at));}inspect(body,file+":"+name);}
  off+=60+size+(size%2);
 }
}
const result=targets.map(({pc,start,end,matches})=>({pc:pc.toString(16),start:start.toString(16),offset:pc-start,length:end-start,matches}));
console.log(JSON.stringify(result,null,2));
fs.writeFileSync(path.join(root,"artifacts/windows-v8-public-gdextension/20261030-01/arena-crash-06-unwind/coff-symbols.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx"});
