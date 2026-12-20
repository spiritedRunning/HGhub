import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {application} from './server.mjs'
test('Only verified mailboxes are saved',async t=>{
 const db=new DatabaseSync(':memory:')
 let time=0,otp
 const server=application(db,async(email,code)=>{otp=code;return true},()=>time)
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 t.after(()=>{server.close();db.close()})
 const request=async(path,code,email='one@example.org')=>(await (await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,code})})).json()).status
 const count=()=>db.prepare('SELECT COUNT(*) AS n FROM waitlist').get().n
 assert.equal(await request('code',null,'bad'),'invalid')
 assert.equal(await request('code'),'sent')
 assert.match(otp,/^[0-9]{6}$/)
 assert.equal(await request('code'),'limit')
 assert.equal(await request('waitlist',otp,'other@example.org'),'wrong')
 for(let n=0;n<5;n++)assert.equal(await request('waitlist','bad'),'wrong')
 assert.equal(await request('waitlist',otp),'wrong')
 time+=60001
 assert.equal(await request('code'),'sent')
 time+=600001
 assert.equal(await request('waitlist',otp),'wrong')
 assert.equal(count(),0)
 for(let i=0;i<2;i++){
  time+=60001
  assert.equal(await request('code'),'sent')
  assert.equal(await request('waitlist',otp,'ONE@example.org'),'ok')
  assert.equal(await request('waitlist',otp),'wrong')
  assert.equal(count(),1)
 }
})
