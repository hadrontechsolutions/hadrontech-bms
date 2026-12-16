// Every inline <script> in office/office.html must be valid JavaScript (a broken string once disabled the whole Office).
const fs=require('fs'),vm=require('vm');
const h=fs.readFileSync(__dirname+'/office/office.html','utf8');let bad=0,n=0;
for(const m of h.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)){n++;try{new vm.Script(m[1])}catch(e){bad++;console.log('SYNTAX ERROR in inline script',n,e.message)}}
console.log(bad?bad+' BROKEN':'ALL '+n+' CHECKS FINE (Office scripts are valid)');process.exit(bad?1:0);
