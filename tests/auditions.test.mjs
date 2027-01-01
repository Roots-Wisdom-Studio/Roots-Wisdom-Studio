import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createAuditions, signupAlert, CHOICES, DATES, WAIVER } from '../server/auditions.mjs';
const PIN='test-pin-123';
const setup=(now='2027-01-02T12:00:00-08:00')=>{
 const m=new Map(),store={get:async k=>m.get(k)||null,set:async(k,v)=>{m.set(k,v)},delete:async k=>{m.delete(k)},keys:async()=>[...m.keys()]};
 const handle=createAuditions({store,pin:PIN,clock:()=>new Date(now)});
 const call=async(method,path,body,pin)=>{const r=await handle(new Request('https://x.test/api/auditions/'+path,{method,headers:pin?{'x-admin-pin':pin}:{},body:body&&JSON.stringify(body)}));return {status:r.status,...await r.json()};};
 return {m,call,store};
};
const good={name:'Test Dancer',phone:'(925) 555-0100',adult:true,date:DATES[0].value,team:CHOICES.team[0],years:'Under 1 year',emergencyName:'Pat Example',emergencyPhone:'925-555-0111',waiverAccepted:true,waiverHash:WAIVER.sha256,signature:'test  dancer'};
test('a sign-up is saved and shows in the list with the PIN only',async()=>{
 const {call}=setup();assert.equal((await call('POST','signup',good)).status,201);
 assert.equal((await call('GET','admin')).status,401);assert.equal((await call('GET','admin',null,'wrong-pin-99')).status,401);
 const l=await call('GET','admin',null,PIN);assert.equal(l.signups.length,1);assert.equal(l.signups[0].name,'Test Dancer');
});
test('dance goals are saved for the list, and can be left blank',async()=>{
 const {call}=setup();await call('POST','signup',{...good,goalShort:' Clean spins ',goalLong:'Compete On2'});
 const [s]=(await call('GET','admin',null,PIN)).signups;assert.equal(s.goalShort,'Clean spins');assert.equal(s.goalLong,'Compete On2');
 assert.equal((await call('POST','signup',good)).status,201);
});
test('incomplete or made-up answers are refused and nothing is saved',async()=>{
 const {m,call}=setup();
 for(const bad of [{name:''},{phone:'555'},{adult:false},{date:'Friday'},{team:''},{team:'Other'},{years:''},{email:'nope'},{emergencyName:''},{emergencyPhone:'12'},{waiverAccepted:false},{signature:''},{signature:'Someone Else'}])assert.equal((await call('POST','signup',{...good,...bad})).status,400,JSON.stringify(bad));
 assert.equal((await call('POST','signup',{...good,website:'spam'})).status,200);assert.equal(m.size,0);
});
test('a date closes when its audition starts',async()=>{
 const {call}=setup('2027-01-07T09:00:00-08:00');
 assert.equal((await call('POST','signup',good)).status,409);assert.equal((await call('POST','signup',{...good,date:DATES[1].value})).status,201);
 assert.deepEqual((await call('GET','dates')).dates.map(d=>d.open),[false,true]);
});
test('decisions and removal need the PIN',async()=>{
 const {m,call}=setup();await call('POST','signup',good);const id=[...m.keys()][0];
 assert.equal((await call('POST','admin/decision',{id,decision:'Training team'})).status,401);assert.equal((await call('POST','admin/remove',{id})).status,401);
 assert.equal((await call('POST','admin/decision',{id,decision:'Training team'},PIN)).signups[0].decision,'Training team');
 assert.equal((await call('POST','admin/decision',{id,decision:'x'},PIN)).status,400);
 assert.equal((await call('POST','admin/remove',{id},PIN)).signups.length,0);
});
test('a missing or short PIN never opens the list',async()=>{
 for(const pin of [undefined,'','1234']){const h=createAuditions({store:{keys:async()=>[]},pin});assert.equal((await h(new Request('https://x.test/api/auditions/admin',{headers:{'x-admin-pin':pin||''}}))).status,401);}
});
test('a failed save is reported, not hidden',async()=>{
 const h=createAuditions({store:{set:async()=>{throw Error('down')}},pin:PIN,clock:()=>new Date('2027-01-02')});
 assert.equal((await h(new Request('https://x.test/api/auditions/signup',{method:'POST',body:JSON.stringify(good)}))).status,502);
});
test('every choice on the page is one the server accepts',()=>{
 const html=fs.readFileSync(new URL('../auditions.html',import.meta.url),'utf8');
 for(const [name,options] of Object.entries({date:DATES.map(d=>d.value),...CHOICES}))
  assert.deepEqual([...html.matchAll(new RegExp(`name=${name} id=\\w+ value="([^"]*)"`,'g'))].map(x=>x[1]).sort(),[...options].sort(),name);
});
test('the exact waiver signed is kept with the sign-up',async()=>{
 const {m,call}=setup();assert.equal((await call('POST','signup',{...good,waiverHash:'old'})).status,409);
 await call('POST','signup',good);const saved=[...m.values()][0].waiver;
 assert.deepEqual(saved.agreement,WAIVER);assert.ok(saved.signedAt);assert.match(WAIVER.sections[0].text,/dance team auditions, team training and rehearsals/);
 const l=await call('GET','admin',null,PIN);assert.equal(l.signups[0].waiver.signature,'test  dancer');assert.equal(l.signups[0].waiver.agreement,undefined);
 assert.equal((await call('GET','waiver')).sha256,WAIVER.sha256);
});
test('each saved sign-up sends one alert, without emergency or waiver details',async()=>{
 const sent=[],m=new Map(),handle=createAuditions({store:{set:async(k,v)=>{m.set(k,v)}},pin:PIN,clock:()=>new Date('2027-01-02'),notify:async s=>{assert.equal(m.size,1);sent.push(signupAlert(s));}});
 const post=body=>handle(new Request('https://x.test/api/auditions/signup',{method:'POST',body:JSON.stringify(body)}));
 assert.equal((await post({...good,name:''})).status,400);assert.equal((await post({...good,website:'spam'})).status,200);assert.equal(sent.length,0);
 assert.equal((await post(good)).status,201);assert.equal(sent.length,1);
 assert.equal(sent[0]._subject,'New audition sign-up: Test Dancer, Wed, January 6, 8:30 PM');assert.equal(sent[0].Phone,good.phone);
 assert.ok(!('Email' in sent[0]));assert.equal(signupAlert({...good,email:'a@b.co'}).Email,'a@b.co');
 assert.doesNotMatch(JSON.stringify(sent[0]),/Pat Example|555-0111|signature|sha256/);
});
test('a failed alert never loses the sign-up',async()=>{
 const m=new Map(),handle=createAuditions({store:{set:async(k,v)=>{m.set(k,v)}},pin:PIN,clock:()=>new Date('2027-01-02'),notify:async()=>{throw Error('down')}});
 assert.equal((await handle(new Request('https://x.test/api/auditions/signup',{method:'POST',body:JSON.stringify(good)}))).status,201);assert.equal(m.size,1);
});
