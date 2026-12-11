import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
const source=readFileSync(new URL('./server.mjs',import.meta.url),'utf8');
const creation=source.slice(source.indexOf("app.post('/api/services',"),source.indexOf("app.patch('/api/services/:id',"));
const chat=source.slice(source.indexOf('async function handleServiceMessage'),source.indexOf("app.delete('/api/services/:id',"));
function harness(){
 let saved={events:[],practice:[]};const routes=new Map();
 const context={
 app:{post:(path,...handlers)=>routes.set(path,handlers.at(-1))},
 requireAdmin(){},requireMember(){},randomUUID,console,
 eventExpiry:date=>date+'T23:59:59.000Z',readSongs:async()=>[],readUsers:async()=>[],
 hasUserRole:()=>true,actionData:x=>x,cleanActionData:x=>x,
 readActions:async()=>structuredClone(saved),writeActions:async data=>{saved=structuredClone(data)},
 serviceSongKeys:()=>({}),serviceSongCategories:()=>({}),serviceClock:x=>x,
 serviceRehearsal:x=>x,addNotification:async()=>{},addAudit:async()=>{},
 serviceEventForClient:event=>structuredClone(event),serviceExpired:()=>false,
 serviceChatAllowed:()=>true,serviceMessages:x=>x
 };
 vm.runInNewContext(creation+'\n'+chat,context);
 async function call(path,body,params={},user='admin'){
 const res={code:200,status(code){this.code=code;return this},json(value){this.body=value;return this}};
 await routes.get(path)({body,params,access:{user:{id:user,name:user}}},res);return res;
 }
 return {call,read:()=>structuredClone(saved)};
}
for(const type of ['meeting','cult','rehearsal']){
 test('Criação persiste '+type+' antes do envio de duas mensagens',async()=>{
 const h=harness();
 const created=await h.call('/api/services',{type,date:'2099-12-13',location:'Sala',serviceTime:'18:00'});
 assert.equal(created.code,201);
 const id=created.body.id;
 assert.equal(h.read().events.length,1);
 assert.equal(h.read().events[0].id,id);
 const route=type==='meeting'?'/api/meetings/:id/messages':'/api/services/:id/messages';
 const first=await h.call(route,{text:'Olá'},{id},'membro-1');
 assert.equal(first.code,201);assert.equal(first.body.messages[0].text,'Olá');
 const second=await h.call(route,{text:'Tudo certo'},{id},'membro-2');
 assert.equal(second.code,201);assert.equal(h.read().events[0].messages.length,2);
 assert.equal(second.body.messages[0].userId,'membro-1');
 assert.equal(second.body.messages[1].userId,'membro-2');
 });
}
test('Reunião exige local e evento inexistente não recebe mensagem',async()=>{
 const h=harness();
 assert.equal((await h.call('/api/services',{type:'meeting',date:'2099-12-13'})).code,400);
 assert.equal((await h.call('/api/meetings/:id/messages',{text:'Olá'},{id:'inexistente'})).code,404);
 assert.equal(h.read().events.length,0);
});
test('Enter envia; Shift+Enter e composição preservam a digitação',()=>{
 const main=readFileSync(new URL('./src/main.js',import.meta.url),'utf8');
 const start=main.indexOf("  document.querySelectorAll('[data-service-chat-form] textarea')");
 const end=main.indexOf("  document.querySelectorAll('[data-refresh-service-chat]')",start);
 let listener,sends=0,prevented=0;
 const textarea={form:{dataset:{},requestSubmit:()=>sends++},addEventListener:(_name,fn)=>listener=fn};
 vm.runInNewContext(main.slice(start,end),{document:{querySelectorAll:()=>[textarea]}});
 const event={key:'Enter',preventDefault:()=>prevented++};
 listener(event);assert.equal(sends,1);assert.equal(prevented,1);
 listener({...event,shiftKey:true});listener({...event,isComposing:true});
 assert.equal(sends,1);
 textarea.form.dataset.sending='true';listener(event);assert.equal(sends,1);
});
