'use strict';
// Test-only loader for actual current authority dependencies; never loads app env/network.
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const names=new Set(['@/lib/enrollment-authority.server','@/lib/enrollment-authority-actions','./enrollment-authority.server','./enrollment-authority-actions','./access-tier.server']);
function authorityDependency(name,resolve,cache=new Map()){
 if(!names.has(name))throw Error('Unexpected authority dependency '+name);
 const base=name.split('/').at(-1);
 function compile(file){file=path.resolve(file);if(cache.has(file))return cache.get(file);const m={exports:{}};cache.set(file,m.exports);
 const req=key=>{if(key==='server-only')return {};if(key==='./access-tier'||key==='@/lib/access-tier')return compile('src/lib/access-tier.ts');if(names.has(key))return authorityDependency(key,resolve,cache);return resolve(key);};
 new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(req,m,m.exports);return m.exports;
 }
 return compile('src/lib/'+base+'.ts');
}
module.exports={authorityDependency,names};
