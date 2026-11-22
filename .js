const fs=require('fs'); const f='src/daftar.html'; let t=fs.readFileSync(f,'utf8');
const rep=(o,n)=>{const c=t.split(o).length-1; if(c!==1){console.error('count '+c+' '+o.slice(0,90));process.exit(1)} t=t.split(o).join(n)};
rep(`  var em=a.email||au.email||"", who=a.name||(em?em.split("@")[0]:"")||label;
  var sub=label;`,`  var who=a.name||label, sub=a.name?label:"";`);
rep(`'<span class="who"><span>'+esc(who)+'</span><small>'+esc(sub)+'</small></span>';`,`'<span class="who"><span>'+esc(who)+'</span>'+(sub?'<small>'+esc(sub)+'</small>':'')+'</span>';`);
fs.writeFileSync(f,t,'utf8'); console.log('ok')
