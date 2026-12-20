const icons={
 globe:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20',
 menu:'M3 6h18M3 12h18M3 18h18',
 download:'M12 2v13m-5-5 5 5 5-5M3 15v4q0 2 2 2h14q2 0 2-2v-4',
 plane:'M22 2 2 10l8 4 4 8ZM10 14 22 2',
 right:'M9 5l7 7-7 7',out:'M5 19 19 5M6 5h13v13',
 ios:'M17 1c0 2-1.7 5-5 5 0-3 2-5 5-5M21 17c-1 3-3 6-5 6-1.4 0-2-1-4-1s-3 1-4 1C4 23-1 11 5 7c3-2 5 0 7 0s5-3 9 1c-4 2-4 7 0 9Z',
 android:'M1 18a11 10 0 0 1 22 0ZM6 10 3 5l1-.6 3 5M17 10l3-5 1 .6-3 5M6 14a1 1 0 1 0 2 0 1 1 0 0 0-2 0M16 14a1 1 0 1 0 2 0 1 1 0 0 0-2 0',
 windows:'M2 3h9v9H2zM13 3h9v9h-9zM2 14h9v9H2zM13 14h9v9h-9z',
 search:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l6 6',
 play:'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M10 8l6 4-6 4Z',
 library:'M3 4v16M8 4v16M13 4v16M17 5l4 15',
 puzzle:'M3 4h6a3 3 0 1 1 6 0h5v6a3 3 0 1 0 0 6v5h-6a3 3 0 1 0-6 0H3v-6a3 3 0 1 0 0-6Z'
}
const $=q=>document.querySelector(q)
for(const el of document.querySelectorAll('i')){
 const k=el.dataset.icon
 const fill=['ios','android','windows'].includes(k)
 el.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round" '+(fill?'fill="currentColor"':'fill="none" stroke="currentColor" stroke-width="1.75"')+'><path d="'+icons[k]+'"/></svg>'
}
const form=$('form'),email=form.elements.email,code=form.elements.code,send=$('#send'),join=$('#join')
let en=localStorage.language==='en',until=0,busy=false,status=''
const strings={
 sent:['验证码已发送，10 分钟内有效。','Code sent. It expires in 10 minutes.'],
 ok:['邮箱已验证，已加入 TestFlight 候补名单。','Email verified. You’re on the TestFlight waitlist.'],
 invalid:['请输入有效的邮箱地址。','Enter a valid email address.'],
 wrong:['验证码错误或已失效，请重试或重新获取。','Incorrect or expired code. Retry or request a new one.'],
 limit:['请求过于频繁，请稍后重试。','Too many requests. Try again later.'],
 unavailable:['邮件服务暂未开通，请稍后再试。','Email delivery is not available yet. Please try later.'],
 error:['请求失败，请稍后再试。','Request failed. Please try again later.']
}
function update(){
 const seconds=Math.ceil((until-Date.now())/1000)
 send.disabled=busy||seconds>0
 join.disabled=busy
 send.textContent=seconds>0?seconds+' s':code.disabled?(en?'Send code':'发送验证码'):(en?'Resend':'重新发送')
 $('output').textContent=strings[status]?.[+en]||''
}
setInterval(()=>{if(until){update();if(Date.now()>=until)until=0}},1000)
function translate(){
 document.documentElement.lang=en?'en':'zh-CN'
 document.title='Yellow Fruit · '+(en?'Cross-platform video player':'跨平台视频播放器')
 for(const el of document.querySelectorAll('[data-en]')){
  el.dataset.zh??=el.innerHTML
  el.innerHTML=en?el.dataset.en:el.dataset.zh
 }
 email.placeholder=en?'Email address':'输入邮箱地址'
 code.placeholder=en?'6-digit code':'6 位验证码'
 update()
}
translate()
$('#lang').onclick=()=>{en=!en;localStorage.language=en?'en':'zh';translate()}
function menu(open){
 $('#nav').classList.toggle('open',open)
 $('#menu').setAttribute('aria-expanded',open)
}
$('#menu').onclick=()=>menu(!$('#nav').classList.contains('open'))
document.addEventListener('click',e=>{if(!e.target.closest('#menu'))menu(false)})
document.addEventListener('keydown',e=>{if(e.key==='Escape')menu(false)})
function tabs(){
 let id=location.hash.slice(1)
 if(!['ios','android','windows'].includes(id)){
  if($('.active'))return
  id=/Android/i.test(navigator.userAgent)?'android':/Windows/.test(navigator.userAgent)?'windows':'ios'
 }
 document.querySelectorAll('.tabs a').forEach((a,i)=>{
  a.classList.toggle('active',a.id===id)
  a.setAttribute('aria-current',String(a.id===id))
  document.querySelectorAll('.guide')[i].hidden=a.id!==id
 })
}
tabs()
window.onhashchange=tabs
email.oninput=()=>{code.disabled=$('#verify').hidden=true;code.value='';status='';update()}
code.onkeydown=e=>{
 if(e.key==='Enter'){
  e.preventDefault()
  form.requestSubmit(join)
 }
}
send.formNoValidate=true
form.onsubmit=async e=>{
 e.preventDefault()
 if(!email.reportValidity())return
 const verifying=e.submitter===join
 if(busy||(!verifying&&until>Date.now()))return
 busy=email.readOnly=code.readOnly=true
 status=''
 update()
 try{
  const response=await fetch(verifying?'/api/waitlist':'/api/code',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:email.value,code:code.value,lang:en?'en':'zh'}),signal:AbortSignal.timeout(16000)})
  status=(await response.json()).status
  if(status==='sent'){
   until=Date.now()+60000
   code.disabled=$('#verify').hidden=false
   code.required=true
   code.value=''
   code.focus()
  }
  if(status==='ok'){
   form.reset()
   form.querySelectorAll('div').forEach(el=>el.hidden=true)
  }
 }catch{status='error'}
 finally{busy=email.readOnly=code.readOnly=false;update()}
}
