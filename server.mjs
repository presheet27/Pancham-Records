import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url)), admin=path.join(root,'PR Admin Panel'), user=path.join(root,'PR User Website'), port=Number(process.env.PORT||5173);
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp'};
function send(res,status,type,body){res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(body)}
function env(){const f=path.join(root,'.env'),out={};if(!fs.existsSync(f))return out;for(const l of fs.readFileSync(f,'utf8').split(/\r?\n/)){const m=l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);if(m&&!l.trimStart().startsWith('#'))out[m[1]]=m[2].replace(/^['"]|['"]$/g,'')}return out}
function page(file){return fs.readFileSync(file,'utf8').replace(/<\/body\s*>/i,'<script src="/pancham-supabase.js"></script></body>')}
const server=http.createServer((req,res)=>{const p=decodeURIComponent(new URL(req.url,'http://localhost').pathname);if(req.method!=='GET'&&req.method!=='HEAD')return send(res,405,'text/plain','GET only');
if(p==='/pancham-config.json'){const e=env();return send(res,200,mime['.json'],JSON.stringify({url:e.SUPABASE_URL||'',publishableKey:e.SUPABASE_PUBLISHABLE_KEY||''}))}
if(p==='/pancham-supabase.js')return send(res,200,mime['.js'],fs.readFileSync(path.join(root,'pancham-supabase.js'),'utf8'));
if(p==='/'){return send(res,200,mime['.html'],'<!doctype html><meta charset="utf-8"><title>Pancham Records</title><main style="font:16px system-ui;max-width:700px;margin:4rem auto"><h1>Pancham Records</h1><ul><li><a href="/admin">Admin panel</a></li><li><a href="/user">Customer website</a></li></ul></main>')}
const aliases={'/admin':path.join(admin,'pancham-records-dashboard.html'),'/user':path.join(user,'index.html')};
if(aliases[p]){try{return send(res,200,mime['.html'],page(aliases[p]))}catch{return send(res,404,'text/plain','Website file not found')}}
let base,rel;if(p.startsWith('/assets/')){base=path.join(user,'assets');rel=p.slice(8)}else if(p.startsWith('/user-assets/')){base=user;rel=p.slice(13)}else if(p.startsWith('/admin-assets/')){base=admin;rel=p.slice(14)}else return send(res,404,'text/plain','Not found');
const file=path.resolve(base,rel);if(!file.startsWith(base+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return send(res,404,'text/plain','File not found');
res.writeHead(200,{'Content-Type':mime[path.extname(file).toLowerCase()]||'application/octet-stream','Cache-Control':'no-store'});return res.end(req.method==='HEAD'?'':fs.readFileSync(file))});
server.listen(port,'127.0.0.1',()=>console.log('Pancham Records ready at http://localhost:'+port+' (Ctrl+C to stop)'));

