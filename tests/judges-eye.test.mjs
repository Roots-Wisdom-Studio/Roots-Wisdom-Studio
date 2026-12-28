import test from 'node:test';
import assert from 'node:assert/strict';
import { OPTIONS, SLOTS, WEB_TAG, publicOptions, checkout } from '../server/judges-eye.mjs';

const presale=new Date('2027-01-10T12:00:00-08:00'),late=new Date('2027-01-17T00:00:00-08:00');
const byId=Object.fromEntries(OPTIONS.map(o=>[o.id,o]));
const PRICE={'compete-clean':45,'own-the-floor':45,both:80,solo:225,duo:389,private:175,couple:250};
const record=(id,option,slot,extra={})=>({id:'gid://d/'+id,status:'OPEN',createdAt:presale.toISOString(),tags:[WEB_TAG],cancelledAt:null,displayFinancialStatus:'PAID',customAttributes:slot?[{key:'Private lesson time',value:slot}]:[],lineItems:{nodes:[{variant:{id:byId[option].variantId}}]},...extra});
function shop({orders=[],drafts=[],rival,deleteFails=false}={}){
 const inputs=[],deleted=[];
 const gql=async(query,vars)=>{
  if(query.includes('draftOrderCreate')){
   inputs.push(vars.input);
   if(rival)drafts.push(rival);
   drafts.push({id:'gid://d/100',status:'OPEN',createdAt:presale.toISOString(),tags:vars.input.tags,customAttributes:vars.input.customAttributes,lineItems:{nodes:[{variant:{id:vars.input.lineItems[0].variantId}}]}});
   return {draftOrderCreate:{draftOrder:{id:'gid://d/100',invoiceUrl:'https://shop.example/invoice'},userErrors:[]}};
  }
  if(query.includes('draftOrderDelete')){
   if(deleteFails)return {draftOrderDelete:{deletedId:null,userErrors:[{message:'completed'}]}};
   deleted.push(vars.id);drafts=drafts.filter(d=>d.id!==vars.id);return {draftOrderDelete:{deletedId:vars.id,userErrors:[]}};
  }
  return {nodes:OPTIONS.map(o=>({id:o.variantId,price:PRICE[o.id]+'.00'})),orders:{nodes:orders},draftOrders:{nodes:[...drafts]}};
 };
 return {gql,inputs,deleted};
}
const person={name:'Test Dancer',email:'t@example.com',phone:'925 555 0100'};
const solo={...person,option:'solo',slot:'4:30 PM',quoted:225};
const taken=e=>e.status===409&&/just taken/.test(e.message);

test('shows flyer presale prices, then door prices after Jan 16',async()=>{
 const prices=async now=>Object.values((await publicOptions({gql:shop().gql,now})).options.map(o=>o.price));
 assert.deepEqual(await prices(presale),[45,45,80,225,389,175,250]);
 assert.deepEqual(await prices(new Date('2027-01-16T23:59:59-08:00')),[45,45,80,225,389,175,250]);
 assert.deepEqual(await prices(late),[55,55,90,235,399,175,250]);
});
test('door price is applied to the Shopify draft; presale uses the listed price',async()=>{
 const a=shop(),b=shop();
 await checkout({gql:a.gql,body:{...person,option:'both',quoted:80},now:presale});
 assert.equal(a.inputs[0].lineItems[0].priceOverride,undefined);
 await checkout({gql:b.gql,body:{...person,option:'both',quoted:90},now:late});
 assert.deepEqual(b.inputs[0].lineItems[0].priceOverride,{amount:'90.00',currencyCode:'USD'});
 await assert.rejects(checkout({gql:shop().gql,body:{...person,option:'both',quoted:80},now:late}),/price changed/);
 const c=shop();await checkout({gql:c.gql,body:{...solo,quoted:235},now:late});
 assert.deepEqual(c.inputs[0].lineItems[0].priceOverride,{amount:'235.00',currencyCode:'USD'});
});
test('all lesson tickets share the three lesson times',async()=>{
 const orders=SLOTS.map((s,i)=>record(i+1,['duo','solo','private'][i],s));
 const out=await publicOptions({gql:shop({orders}).gql,now:presale});
 assert.deepEqual(out.options.map(o=>o.full),[false,false,false,true,true,true,true]);
 const lesson={...person,option:'private',slot:'4:30 PM',quoted:175};
 for(const other of ['solo','duo','private','couple'])await assert.rejects(checkout({gql:shop({orders:[record(1,other,'4:30 PM')]}).gql,body:lesson,now:presale}),taken);
 await assert.rejects(checkout({gql:shop({orders:[record(1,'private','4:30 PM')]}).gql,body:solo,now:presale}),taken);
 const s=shop();await checkout({gql:s.gql,body:lesson,now:presale});
 assert.equal(s.inputs[0].lineItems[0].variantId,byId.private.variantId);
 assert.ok(s.inputs[0].reserveInventoryUntil);
 const couple={...lesson,option:'couple',quoted:250},c=shop();
 await assert.rejects(checkout({gql:c.gql,body:couple,now:presale}),/partner/);
 await checkout({gql:c.gql,body:{...couple,partner:'Test Partner'},now:presale});
 assert.equal(c.inputs[0].lineItems[0].variantId,byId.couple.variantId);
 assert.ok(c.inputs[0].customAttributes.some(a=>a.key==='Partner name'&&a.value==='Test Partner'));
 await assert.rejects(checkout({gql:shop({orders:[record(1,'duo','4:30 PM')]}).gql,body:solo,now:presale}),taken);
});
test('refunded and cancelled orders free the time',async()=>{
 const orders=[record(1,'duo','4:30 PM',{displayFinancialStatus:'REFUNDED'}),record(2,'solo','4:30 PM',{cancelledAt:'2027-01-09T00:00:00Z'})];
 assert.ok((await checkout({gql:shop({orders}).gql,body:solo,now:presale})).checkoutUrl);
});
test('an abandoned website checkout is withdrawn before its time is resold',async()=>{
 const old=record(5,'solo','4:30 PM',{createdAt:new Date(presale-11*60000).toISOString()});
 const s=shop({drafts:[old]});await checkout({gql:s.gql,body:solo,now:presale});
 assert.deepEqual(s.deleted,['gid://d/5']);
 await assert.rejects(checkout({gql:shop({drafts:[old],deleteFails:true}).gql,body:solo,now:presale}),taken);
});
test('a draft made by hand holds its time',async()=>{
 const manual=record(5,'solo','4:30 PM',{tags:[],createdAt:'2026-12-30T00:00:00Z'});
 await assert.rejects(checkout({gql:shop({drafts:[manual]}).gql,body:solo,now:presale}),taken);
});
test('when two people pick a time at once, only the earlier keeps it',async()=>{
 const loses=shop({rival:record(99,'duo','4:30 PM')});
 await assert.rejects(checkout({gql:loses.gql,body:solo,now:presale}),taken);
 assert.deepEqual(loses.deleted,['gid://d/100']);
 assert.ok((await checkout({gql:shop({rival:record(101,'duo','4:30 PM')}).gql,body:solo,now:presale})).checkoutUrl);
});
test('requires lesson time, partner name and contact details',async()=>{
 const go=body=>checkout({gql:shop().gql,body,now:presale});
 await assert.rejects(go({...solo,slot:''}),/lesson time/);
 await assert.rejects(go({...solo,option:'duo',quoted:389}),/partner/);
 await assert.rejects(go({...solo,phone:'123'}),/mobile/);
});
test('tickets close when their first class starts',async()=>{
 const out=await publicOptions({gql:shop().gql,now:new Date('2027-01-23T13:00:00-08:00')});
 assert.deepEqual(out.options.map(o=>o.closed),[true,false,true,true,true,false,false]);
 const later=await publicOptions({gql:shop().gql,now:new Date('2027-01-23T15:30:00-08:00')});
 assert.ok(later.options.every(o=>o.closed));
});
