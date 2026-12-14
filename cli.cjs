#!/usr/bin/env node
const {scan}=require("./src/packcheck.js");
const fs=require("node:fs");
async function main() {
  const args=process.argv.slice(2);
  const files=args.filter(x=>!["--json","--strict"].includes(x));
  if(files.length!==1 || args.includes("--help")){
    console.log("node cli.cjs project.zip [--json] [--strict]");
    return args.includes("--help") ? 0 : 2;
  }
  if(fs.statSync(files[0]).size>256*1024*1024) throw Error("ZIP exceeds 256 MiB");
  const report=await scan(fs.readFileSync(files[0]));
  if(args.includes("--json")) console.log(JSON.stringify(report,null,2));
  else {
    console.log(report.projects.length+" project(s), "+report.files+" files, "+report.checked+" paths checked, "+report.skipped+" unresolved expressions");
    for(const row of report.issues) console.log(row.level.toUpperCase(),row.code,
      row.file+(row.line?":"+row.line:""),row.target,row.suggestion?"→ "+row.suggestion:"");
  }
  return report.issues.some(r=>r.level==="error"||args.includes("--strict"))?1:0;
}
main().then(n=>process.exitCode=n).catch(e=>{console.error("Packcheck:",e.message);process.exitCode=2;});
