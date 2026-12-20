import {createServer} from 'node:http'
import {randomInt} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync, readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

const types={'/':'text/html; charset=utf-8','/app.js':'text/javascript; charset=utf-8','/style.css':'text/css','/summit.webp':'image/webp','/fruit.svg':'image/svg+xml'}
const assets=new Map(Object.keys(types).map(path=>[path,readFileSync(new URL('public'+(path==='/'?'/index.html':path),import.meta.url))]))
async function deliver(email,code,lang){
 const {RESEND_API_KEY,MAIL_FROM}=process.env
 if(!RESEND_API_KEY||!MAIL_FROM)return false
 const en=lang==='en'
 const result=await fetch('https://api.resend.com/emails',{
  method:'POST',
  headers:{Authorization:'Bearer '+RESEND_API_KEY,'Content-Type':'application/json'},
  body:JSON.stringify({from:MAIL_FROM,to:[email],subject:en?'Yellow Fruit verification code':'Yellow Fruit 邮箱验证码',
   text:en?'Your Yellow Fruit TestFlight waitlist code is '+code+'. It expires in 10 minutes. If you did not request it, ignore this email.':'你的 Yellow Fruit TestFlight 候补登记验证码为 '+code+'，10 分钟内有效。如非本人操作，请忽略。'}),
  signal:AbortSignal.timeout(12000)
 })
 if(!result.ok)throw Error('Delivery failed')
 return true
}
export function application(db,mail=deliver,now=Date.now){
 db.exec('CREATE TABLE IF NOT EXISTS waitlist(email TEXT PRIMARY KEY, lang TEXT, verified_at TEXT DEFAULT CURRENT_TIMESTAMP)')
 const save=db.prepare('INSERT OR IGNORE INTO waitlist(email, lang) VALUES (?,?)')
 const pending=new Map(),limits=new Map()
 function allowed(key,max,period){
  let item=limits.get(key)
  if(!item||item.expiry<=now()){
   item={count:0,expiry:now()+period}
   limits.set(key,item)
  }
  return ++item.count<=max
 }
 const cleanup=setInterval(()=>{
  for(const map of [pending,limits])for(const [key,value] of map)if(value.expiry<=now())map.delete(key)
 },60000).unref()
 const app=createServer(async(req,res)=>{
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
  res.setHeader('X-Content-Type-Options','nosniff')
  const path=req.url.split('?')[0]
  if((req.method==='GET'||req.method==='HEAD')&&assets.has(path)){
   res.writeHead(200,{'Content-Type':types[path]})
   return res.end(assets.get(path))
  }
  function reply(status,http=200){
   res.writeHead(http,{'Content-Type':'application/json','Cache-Control':'no-store'})
   res.end(JSON.stringify({status}))
  }
  if(req.method!=='POST'||!['/api/code','/api/waitlist'].includes(path))return reply('error',404)
  if(req.headers['content-type']?.split(';')[0]!=='application/json'||req.headers['sec-fetch-site']==='cross-site')return reply('invalid',400)
  const ip=req.socket.remoteAddress
  if(!allowed('requests:'+ip,80,60000))return reply('limit',429)
  let data
  try{
   let raw=''
   for await(const chunk of req){raw+=chunk;if(raw.length>1024)return reply('invalid',413)}
   data=JSON.parse(raw)
  }catch{return reply('invalid',400)}
  const email=typeof data?.email==='string'?data.email.trim().toLowerCase():''
  if(email.length>254||!/^[a-z0-9_+%-][a-z0-9_.+%-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)||email.includes('..'))return reply('invalid',400)
  if(path==='/api/code'){
   if(!allowed('burst:'+email,1,60000)||!allowed('email:'+email,5,3600000)||!allowed('ip:'+ip,20,3600000)||!allowed('total',200,3600000))return reply('limit',429)
   const code=String(randomInt(1000000)).padStart(6,'0')
   const lang=data.lang==='en'?'en':'zh'
   try{
    if(!await mail(email,code,lang))return reply('unavailable',503)
   }catch{return reply('error',502)}
   pending.set(email,{code,lang,expiry:now()+600000,tries:5})
   return reply('sent')
  }
  const entry=pending.get(email)
  if(!entry||entry.expiry<=now()||entry.tries<=0)return reply('wrong',400)
  entry.tries--
  if(entry.code!==data.code)return reply('wrong',400)
  try{save.run(email,entry.lang)}catch{return reply('error',500)}
  pending.delete(email)
  return reply('ok')
 })
 app.on('close',()=>clearInterval(cleanup))
 return app
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const dir=new URL('./data/',import.meta.url)
 mkdirSync(dir,{recursive:true})
 const db=new DatabaseSync(fileURLToPath(new URL('verified.sqlite',dir)))
 const server=application(db)
 if(process.argv.includes('--export')){
  console.log('email,lang,verified_at')
  for(const r of db.prepare('SELECT * FROM waitlist ORDER BY verified_at').iterate())console.log([r.email,r.lang,r.verified_at].join(','))
  db.close()
 }else{
  const port=Number(process.env.PORT||4317)
  server.listen(port,'127.0.0.1',()=>console.log('Yellow Fruit http://127.0.0.1:'+port))
 }
}
