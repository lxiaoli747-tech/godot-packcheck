const {test,after}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const os=require("node:os");
const {execFileSync,spawnSync}=require("node:child_process");
const {scan}=require("../src/packcheck.js");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gdpack-"));
after(()=>fs.rmSync(dir,{recursive:true,force:true}));
execFileSync(process.platform==="win32"?"python":"python3",[path.join(__dirname,"fixtures.py"),dir]);
const get=n=>scan(fs.readFileSync(path.join(dir,n+".zip")));
test("valid deflate and Unicode",async()=>{
  const r=await get("clean");
  assert.equal(r.checked,4);
  assert.deepEqual(r.issues,[]);
});
test("case suggestion and missing texture point to the correct lines",async()=>{
  const r=await get("broken");
  assert.deepEqual(r.issues.map(x=>[x.code,x.line,x.suggestion]),[["CASE",3,"art/leaf.png"],["MISSING",3,""]]);
});
test("nested roots never borrow each other's assets, STORE supported",async()=>{
  const r=await get("nested");
  assert.equal(r.projects.length,2);
  assert.equal(r.issues.length,1);
  assert.equal(r.issues[0].file,"demo/plugins/project/water.gd");
});
test("comments, relative paths, shaders and UID fallbacks",async()=>{
  const r=await get("paths");
  assert.equal(r.checked,8);
  assert.equal(r.skipped,2);
  assert.deepEqual(r.issues.map(x=>x.level),["review"]);
});
test("identify private filenames, caches and packed games",async()=>{
  const r=await get("risk");
  assert.deepEqual(r.issues.map(x=>x.code).sort(),["BUILD","CACHE","CACHE","PRIVATE","PRIVATE"]);
});
for(const [n,code] of [["outside","OUTSIDE"],["collision","COLLISION"],["noproj","NO_PROJECT"]])
  test(n,async()=>assert.equal((await get(n)).issues[0].code,code));
for(const [n,msg] of [["unsafe",/Unsafe/],["oversize",/limit/],["checksum",/Damaged/]])
  test(n,()=>assert.rejects(get(n),msg));
test("truncated or random input",()=>assert.rejects(scan(new Uint8Array(9)),/directory/));
test("CLI exit status and JSON",()=>{
  for(const [n,extra,status] of [["clean",[],0],["risk",[],0],["risk",["--strict"],1],["broken",[],1],["unsafe",[],2]]){
    const r=spawnSync(process.execPath,[path.join(__dirname,"../cli.cjs"),path.join(dir,n+".zip"),"--json",...extra]);
    assert.equal(r.status,status);
    if(status!==2) assert.ok(JSON.parse(r.stdout).projects);
  }
});
