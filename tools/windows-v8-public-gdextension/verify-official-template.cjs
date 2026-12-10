"use strict";
// Verify the already installed Windows export template directly against its
// official ZIP entry. Range requests avoid downloading 1.25 GB of other platforms.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto"),zlib=require("node:zlib");
const root=path.resolve(__dirname,"../.."),base=path.join(root,"artifacts/windows-v8-public-gdextension/20261030-01");
const url="https://github.com/godotengine/godot-builds/releases/download/4.6.2-stable/Godot_v4.6.2-stable_export_templates.tpz";
const sha=b=>crypto.createHash("sha256").update(b).digest("hex");
async function range(first,last){
 const response=await fetch(url,{headers:{Range:`bytes=${first}-${last}`},signal:AbortSignal.timeout(60000)});
 if(response.status!==206){await response.body?.cancel();throw Error("Server did not honor bounded range: "+response.status);}
 const expected=last-first+1;
 assert.equal(Number(response.headers.get("content-length")),expected);
 assert.ok(response.headers.get("content-range").startsWith(`bytes ${first}-${last}/`));
 const bytes=Buffer.from(await response.arrayBuffer());assert.equal(bytes.length,expected);return bytes;
}
function crc32(bytes){let crc=0xffffffff;for(const value of bytes){crc^=value;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
const officialWindowsTemplateSha256 = "3b2d3f99bd640961aad1a1a200f0f7233b7de45b02801ce22d3224dc294d93d1";

function inspectOfficialWindowsTemplate(selected = path.join(process.env.APPDATA, "Godot/export_templates/4.6.2.stable/windows_release_x86_64.exe")) {
  const requested = path.resolve(selected);
  assert.ok(fs.statSync(requested, {throwIfNoEntry: false})?.isFile(), "缺少官方 Godot 4.6.2 Windows 模板：" + requested);
  const binary = fs.realpathSync(requested);
  const sha256 = sha(fs.readFileSync(binary));
  const provenancePath = path.join(base, "official-export-template.json");
  const receipt = JSON.parse(fs.readFileSync(provenancePath, "utf8"));
  assert.equal(sha256, officialWindowsTemplateSha256, binary);
  assert.equal(receipt.kind, "official-godot-export-template-entry", provenancePath);
  assert.equal(receipt.passed, true, provenancePath);
  assert.equal(receipt.releaseTag, "4.6.2-stable", provenancePath);
  assert.equal(receipt.entry.name, "templates/windows_release_x86_64.exe", provenancePath);
  assert.equal(receipt.officialEntrySha256, sha256, provenancePath);
  assert.equal(receipt.installedSha256, sha256, provenancePath);
  return {commonHost: {path: binary, realPath: binary, sha256}, provenancePath,
    commonHostProvenance: {...receipt, artifactPath: binary, artifactSha256: sha256,
      distribution: "windows-release-x86_64", sharedHost: false}};
}

module.exports = {inspectOfficialWindowsTemplate, officialWindowsTemplateSha256};

if (require.main === module) (async()=>{
 const head=await fetch(url,{method:"HEAD",signal:AbortSignal.timeout(30000)});assert.equal(head.status,200);
 const size=Number(head.headers.get("content-length"));assert.ok(size>65557&&size<0xffffffff);
 const tail=await range(size-65557,size-1);let eocd=-1;
 for(let i=tail.length-22;i>=0;i--)if(tail.readUInt32LE(i)===0x06054b50&&i+22+tail.readUInt16LE(i+20)===tail.length){eocd=i;break;}
 assert.ok(eocd>=0);const centralSize=tail.readUInt32LE(eocd+12),centralOffset=tail.readUInt32LE(eocd+16);
 assert.ok(centralSize<4*1024*1024);
 const central=await range(centralOffset,centralOffset+centralSize-1);let selected;
 for(let o=0;o<central.length;){assert.equal(central.readUInt32LE(o),0x02014b50);const nl=central.readUInt16LE(o+28),el=central.readUInt16LE(o+30),cl=central.readUInt16LE(o+32),name=central.toString("utf8",o+46,o+46+nl);
  if(name==="templates/windows_release_x86_64.exe")selected={name,method:central.readUInt16LE(o+10),crc32:central.readUInt32LE(o+16),compressedSize:central.readUInt32LE(o+20),size:central.readUInt32LE(o+24),offset:central.readUInt32LE(o+42)};
  o+=46+nl+el+cl;
 }
 assert.ok(selected);assert.equal(selected.method,8);assert.ok(selected.compressedSize<100*1024*1024&&selected.size<200*1024*1024);
 const localHeader=await range(selected.offset,selected.offset+29);assert.equal(localHeader.readUInt32LE(0),0x04034b50);
 const dataOffset=selected.offset+30+localHeader.readUInt16LE(26)+localHeader.readUInt16LE(28);
 const compressed=await range(dataOffset,dataOffset+selected.compressedSize-1);
 const official=zlib.inflateRawSync(compressed,{maxOutputLength:selected.size});assert.equal(official.length,selected.size);assert.equal(crc32(official),selected.crc32);
 const installed=path.join(process.env.APPDATA,"Godot/export_templates/4.6.2.stable/windows_release_x86_64.exe");
 const installedSha256=sha(fs.readFileSync(installed)),officialEntrySha256=sha(official);
 const result={passed:installedSha256===officialEntrySha256,kind:"official-godot-export-template-entry",releaseTag:"4.6.2-stable",url,
  archiveBytes:size,archiveFullHashVerified:false,entry:selected,officialEntrySha256,installedPath:installed,installedSha256,
  transferredBytes:65557+centralSize+30+selected.compressedSize,engineBuilt:false,frozenPlatformFilesDownloaded:false};
 fs.writeFileSync(path.join(base,"official-export-template.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx"});
 assert.ok(result.passed);console.log(JSON.stringify(result));
})().catch(error=>{console.error(error);process.exitCode=1;});
