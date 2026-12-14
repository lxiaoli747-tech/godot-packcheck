/* Godot Packcheck | One engine for the offline viewer and Node.js. */
const Packcheck = (() => {
  "use strict";
  const text = new TextDecoder("utf-8", {fatal:true});
  const MAX_FILE = 4 * 1024 * 1024, MAX_TEXT = 32 * 1024 * 1024;
  const crcTable = Uint32Array.from({length:256}, (_, n) => {
    for (let j=0; j<8; j++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });
  function crc32(data) {
    let c = 0xffffffff;
    for (const n of data) c = crcTable[(c ^ n) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function expect(value, message="Invalid ZIP structure") {
    if (!value) throw new Error(message);
  }
  // Never extract files. Only inflate relevant text, enforcing a running limit.
  function directory(bytes) {
    expect(bytes.length <= 256*1024*1024, "ZIP exceeds 256 MiB");
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = i=>v.getUint16(i,true), u32 = i=>v.getUint32(i,true);
    let end = bytes.length-22;
    for (; end >= Math.max(0,bytes.length-65557); end--) {
      if (u32(end)===0x06054b50 && end+22+u16(end+20)===bytes.length) break;
    }
    expect(end >= Math.max(0,bytes.length-65557), "Cannot find ZIP directory");
    expect(!u16(end+4) && !u16(end+6) && u16(end+8)===u16(end+10), "Split ZIP unsupported");
    const count=u16(end+10), base=u32(end+16);
    expect(count < 65535 && base + u32(end+12) === end,"Unsupported ZIP64 or damaged directory");
    let pos=base, budget=MAX_TEXT;
    const files=new Map();
    for(let i=0; i<count; i++) {
      expect(pos+46<=end && u32(pos)===0x02014b50);
      const flags=u16(pos+8), method=u16(pos+10), crc=u32(pos+16);
      const packed=u32(pos+20), size=u32(pos+24), offset=u32(pos+42);
      const len=u16(pos+28), start=pos+46;
      pos=start+len+u16(pos+30)+u16(pos+32);
      expect(pos<=end && len<=4096);
      const name=text.decode(bytes.subarray(start,start+len));
      expect(name && !/[\\\x00-\x1f\x7f]/.test(name) && !/^(?:\/|[a-z]:)/i.test(name)
        && !name.split("/").some(x=>x===".."||x===".") && !name.includes("//"),"Unsafe ZIP path");
      expect(!(flags & 1),"Encrypted ZIP unsupported");
      if(name.endsWith("/")) continue;
      expect(!files.has(name),"Duplicate ZIP entry: "+name);
      expect(offset+30<=base && u32(offset)===0x04034b50);
      const n=u16(offset+26), first=offset+30+n+u16(offset+28);
      expect(first+packed<=base && u16(offset+8)===method && n===len
        && text.decode(bytes.subarray(offset+30,offset+30+n))===name,"Inconsistent ZIP entry");
      files.set(name,async()=>{
        expect(size<=MAX_FILE && size<=budget,"Text scan limit exceeded: "+name);
        budget-=size;
        const data=bytes.subarray(first,first+packed);
        let raw=data;
        if(method===8) {
          const reader=new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
          raw=new Uint8Array(size);
          let length=0;
          try {
            while(true) {
              const {done,value}=await reader.read();
              if(done) break;
              expect(length+value.length<=size,"Bad decompressed size");
              raw.set(value,length);
              length+=value.length;
            }
            expect(length===size);
          } finally { await reader.cancel().catch(()=>{}); }
        } else expect(method===0,"Only STORE and DEFLATE text are supported");
        expect(raw.length===size && crc32(raw)===crc,"Damaged text: "+name);
        return text.decode(raw);
      });
    }
    expect(pos===end);
    return files;
  }
  function collapse(path) {
    const parts=[];
    for(const part of path.split("/")) {
      if(!part||part===".") continue;
      if(part==="..") { if(!parts.length) return null; parts.pop(); }
      else parts.push(part);
    }
    return parts.join("/");
  }
  // Only literal arguments and serialized bindings. Avoid reporting comments,
  // arbitrary dialogue strings and dynamically constructed filenames as missing.
  function references(name,src,visit,partial) {
    const gd=/\.gd$/i.test(name), shader=/\.(gdshader|gdshaderinc)$/i.test(name);
    let line=1, last=0;
    const pattern=gd ? /#[^\n]*|"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g
      : shader ? /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"/g
      : /[;#][^\n]*|"(?:\\.|[^"\\\n])*"/g;
    for (const m of src.matchAll(pattern)) {
      line+=(src.slice(last,m.index).match(/\n/g)||[]).length;
      last=m.index;
      const token=m[0];
      if(!/^["']/.test(token)||token.startsWith('"""')||token.startsWith("'''")) continue;
      const before=src.slice(Math.max(0,m.index-128),m.index);
      const after=src.slice(m.index+token.length,m.index+token.length+128);
      let path=token.slice(1,-1);
      if (gd) {
        if (!/(?:\b(?:preload|load)\s*\(\s*|\bextends\s+)$/.test(before)) continue;
        if (!/\bextends\s+$/.test(before) && !/^\s*[,)]/.test(after)) { partial(); continue; }
      } else if(shader) {
        if(!/#\s*include\s*$/.test(before)) continue;
      } else if(name.endsWith("project.godot")) {
        if (!/(?:run\/main_scene|config\/icon|boot_splash\/image|\w+)\s*=\s*$/.test(before)) continue;
        if(!/^\*?(res|uid):\/\//.test(path)) continue;
        if(!/(?:run\/main_scene|config\/icon|boot_splash\/image)\s*=\s*$/.test(before) && !path.startsWith("*")) continue;
        path=path.replace(/^\*/,"");
      } else if (!/\bpath\s*=\s*$/.test(before) ||
        !/^\s*\[ext_resource\s/.test(src.slice(src.lastIndexOf("\n",m.index-1)+1,m.index))) continue;
      if(!path || path.startsWith("user://")) continue;
      if(path.startsWith("uid://")||path.includes("\\")||path.includes("::")) { partial(); continue; }
      if(path.startsWith("res://")) path=path.slice(6);
      else if(shader || /\b(?:preload\s*\(\s*|extends\s+)$/.test(before) || /\.(tscn|tres)$/i.test(name))
        path=name.slice(0,name.lastIndexOf("/")+1)+path;
      else { partial(); continue; }
      visit(line,collapse(path));
    }
  }
  async function scan(bytes) {
    const files=directory(bytes);
    const names=Array.from(files.keys()).sort();
    const ignored=/(^|\/)(?:\.godot|\.git|__MACOSX)\//;
    const projects=names.filter(n=>/(^|\/)project\.godot$/.test(n) && !ignored.test(n))
      .map(n=>n.slice(0,-"project.godot".length));
    const issues=[];
    const add=(level,code,file,line=0,target="",suggestion="")=>{
      expect(issues.length<5000,"More than 5000 findings");
      issues.push({level,code,file,line,target,suggestion});
    };
    if(!projects.length) add("error","NO_PROJECT","/");
    const index=new Map(), caches=new Set();
    for(const name of names) {
      const key=name.normalize("NFC").toLowerCase();
      if(index.has(key)) add("error","COLLISION",name,0,"",index.get(key));
      else index.set(key,name);
      const cache=name.match(/^(.*?(?:^|\/)(?:\.git|\.godot))\//);
      if (cache) { caches.add(cache[1]+"/"); continue; }
      if(/(?:^|\/)(?:\.env(?:\..+)?|export_credentials\.cfg|id_rsa|id_ed25519|[^/]+\.(?:key|pem|p12|pfx|keystore|jks))$/i.test(name))
        add("review","PRIVATE",name);
      if(/\.(?:pck|exe|apk|aab|dmg)$/i.test(name)) add("review","BUILD",name);
    }
    for(const path of caches) add("review","CACHE",path);
    const roots=new Set(projects), visited=new Set();
    let checked=0, skipped=0, scanned=0;
    for(const name of names) {
      if(ignored.test(name)||!/(?:^|\/)project\.godot$|\.(?:gd|tscn|tres|gdshader|gdshaderinc)$/i.test(name)) continue;
      let root=name.slice(0,name.lastIndexOf("/")+1);
      while(root && !roots.has(root)) root=root.slice(0,root.lastIndexOf("/",root.length-2)+1);
      if(!roots.has(root)) continue;
      scanned++;
      const src=await files.get(name)();
      const lines=src.split("\n");
      references(name.slice(root.length),src,(line,rel)=>{
        checked++;
        if(rel===null) {add("error","OUTSIDE",name,line);return;}
        const absolute=root+rel;
        visited.add(absolute);
        if(files.has(absolute)) return;
        const real=index.get(absolute.normalize("NFC").toLowerCase());
        const uidFallback=/\.(tscn|tres)$/i.test(name) && /\buid\s*=\s*"uid:\/\//.test(lines[line-1]);
        add(uidFallback?"review":"error",real?"CASE":"MISSING",name,line,"res://"+rel,real||"");
      },()=>skipped++);
    }
    return {projects,files:names.length,scanned,checked,unique:visited.size,skipped,issues};
  }
  return {scan};
})();
if(typeof module!=="undefined") module.exports=Packcheck;
