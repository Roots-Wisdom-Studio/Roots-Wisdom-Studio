// The Judge's Eye with Billy Fajardo (Sat, Jan 23, 2027): one registration page, seven choices.
// Same checkout as The Art of Salsa: the server sets the price, creates a Shopify draft order and sends the
// buyer to Shopify's hosted invoice checkout, which works while the storefront password is on.
// Solo, Duo and the lesson-only tickets share three lesson times, so availability is tracked per time, not per ticket.
import { SalsaError as RegistrationError } from './salsa.mjs';
export { RegistrationError };
export const TAG='judges-eye';
export const WEB_TAG='judges-eye-web';
export const HOLD_MINUTES=10;
export const PRESALE_ENDS='2027-01-17T00:00:00-08:00'; // presale runs through the end of Sat, Jan 16
export const SLOTS=['3:30 PM','4:30 PM','5:30 PM'];
const SLOT_KEY='Private lesson time';
const v=id=>'gid://shopify/ProductVariant/'+id;
// closes = start of the first class the ticket includes. door = price once presale ends.
export const OPTIONS=[
 {id:'compete-clean',variantId:v('69456128180452'),name:'Compete Clean',label:'One workshop · 1 PM',detail:'Fix the mistakes that cost you points',door:55,closes:'2027-01-23T13:00:00-08:00'},
 {id:'own-the-floor',variantId:v('69456128213220'),name:'Own the Floor',label:'One workshop · 2 PM',detail:'What makes the audience remember you',door:55,closes:'2027-01-23T14:00:00-08:00'},
 {id:'both',variantId:v('69456128245988'),name:'Both workshops',label:'1–3 PM',detail:'Compete Clean + Own the Floor',door:90,closes:'2027-01-23T13:00:00-08:00'},
 {id:'solo',variantId:v('69456128278756'),name:'Solo Experience',label:'For 1 dancer',detail:'Both workshops + 1 private lesson (55 min)',door:235,lesson:true,closes:'2027-01-23T13:00:00-08:00'},
 {id:'duo',variantId:v('69456128311524'),name:'Duo Experience',label:'For 2 dancers',detail:'Both workshops + 1 couples lesson (55 min)',door:399,lesson:true,partner:true,closes:'2027-01-23T13:00:00-08:00'},
 {id:'private',variantId:v('69460555759844'),name:'Private lesson only',label:'For 1 dancer',detail:'55 minutes with Billy. Workshops not included.',door:175,lesson:true,closes:'2027-01-23T15:30:00-08:00'},
 {id:'couple',variantId:v('69460855652580'),name:'Couples lesson only',label:'For 2 dancers',detail:'55 minutes with Billy. Workshops not included.',door:250,lesson:true,partner:true,closes:'2027-01-23T15:30:00-08:00'},
];
const LESSON_VARIANTS=new Set(OPTIONS.filter(o=>o.lesson).map(o=>o.variantId));
const RELEASED=new Set(['REFUNDED','VOIDED','EXPIRED']);
const num=gid=>Number(String(gid).split('/').pop());

// Drafts and orders are listed without a search filter: Shopify's search index lags by a few seconds,
// which is long enough to sell the same lesson time twice.
const SNAPSHOT=`query($ids:[ID!]!){
 nodes(ids:$ids){... on ProductVariant{id price}}
 draftOrders(first:100,sortKey:ID,reverse:true){nodes{id status createdAt tags customAttributes{key value} lineItems(first:5){nodes{variant{id}}}}}
 orders(first:250,sortKey:CREATED_AT,reverse:true){nodes{id cancelledAt displayFinancialStatus customAttributes{key value} lineItems(first:5){nodes{variant{id}}}}}
}`;

export async function snapshot(gql,now=new Date()){
 const d=await gql(SNAPSHOT,{ids:OPTIONS.map(o=>o.variantId)});
 const prices=Object.fromEntries(d.nodes.filter(Boolean).map(n=>[n.id,Number(n.price)]));
 const hasLesson=o=>o.lineItems.nodes.some(li=>LESSON_VARIANTS.has(li.variant?.id));
 const slot=o=>o.customAttributes.find(a=>a.key===SLOT_KEY)?.value||null;
 const taken=[],expired=[];
 for(const o of d.orders.nodes)if(hasLesson(o)&&!o.cancelledAt&&!RELEASED.has(o.displayFinancialStatus))taken.push({id:o.id,kind:'order',slot:slot(o)});
 for(const o of d.draftOrders.nodes){
  if(!hasLesson(o)||o.status==='COMPLETED')continue;
  // Website drafts hold a time for HOLD_MINUTES; a draft Luis or Claudia makes by hand holds it until deleted.
  const lapsed=o.tags.includes(WEB_TAG)&&new Date(o.createdAt).getTime()+HOLD_MINUTES*60000<=now.getTime();
  (lapsed?expired:taken).push({id:o.id,kind:'draft',slot:slot(o)});
 }
 return {prices,taken,expired};
}

export function openSlots(snap){
 if(snap.taken.length>=SLOTS.length)return [];
 const used=new Set(snap.taken.map(t=>t.slot));
 return SLOTS.filter(s=>!used.has(s));
}

export function optionStatus(option,snap,now=new Date()){
 const presale=now<new Date(PRESALE_ENDS),listed=snap.prices[option.variantId];
 const closed=now>=new Date(option.closes);
 const atDoor=!presale;
 return {id:option.id,closed,full:closed||listed==null||!!option.lesson&&!openSlots(snap).length,price:atDoor?option.door:listed,override:atDoor};
}

export async function publicOptions({gql,now=new Date()}){
 const snap=await snapshot(gql,now);
 return {presale:now<new Date(PRESALE_ENDS),slots:SLOTS.map(time=>({time,open:openSlots(snap).includes(time)})),
  options:OPTIONS.map(o=>{const s=optionStatus(o,snap,now);return {id:o.id,name:o.name,label:o.label,detail:o.detail,door:o.door,lesson:!!o.lesson,partner:!!o.partner,price:s.price,full:s.full,closed:s.closed};})};
}

const remove=(gql,id)=>gql(`mutation($id:ID!){draftOrderDelete(input:{id:$id}){deletedId userErrors{message}}}`,{id});

export async function checkout({gql,body,now=new Date()}){
 const option=OPTIONS.find(o=>o.id===body.option);
 if(!option)throw new RegistrationError('Choose a ticket');
 const [name,email,phone,partner,slot]=['name','email','phone','partner','slot'].map(k=>String(body[k]??'').trim().slice(0,200));
 if(!name||!email.includes('@')||phone.replace(/\D/g,'').length<10)throw new RegistrationError('Please enter your name, email and mobile number');
 if(option.partner&&!partner)throw new RegistrationError('Please enter your partner’s name');
 if(option.lesson&&!SLOTS.includes(slot))throw new RegistrationError('Choose a lesson time');
 const snap=await snapshot(gql,now),s=optionStatus(option,snap,now);
 if(s.closed)throw new RegistrationError('Registration for this ticket has closed.',409);
 if(s.full)throw new RegistrationError('This ticket is sold out.',409);
 if(option.lesson&&!openSlots(snap).includes(slot))throw new RegistrationError('That lesson time was just taken. Please choose another.',409);
 if(Number(body.quoted)!==s.price)throw new RegistrationError('The price changed. Please review it and continue.',409);
 // An abandoned checkout link stays payable, so withdraw it before giving its time to someone else.
 if(option.lesson)for(const old of snap.expired.filter(d=>d.slot===slot)){
  const r=await remove(gql,old.id);
  if(r.draftOrderDelete.userErrors.length)throw new RegistrationError('That lesson time was just taken. Please choose another.',409);
 }
 const customAttributes=[{key:'Dancer name',value:name},{key:'Mobile',value:phone}];
 if(option.partner)customAttributes.push({key:'Partner name',value:partner});
 if(option.lesson)customAttributes.push({key:SLOT_KEY,value:slot});
 const line={variantId:option.variantId,quantity:1};
 if(s.override)line.priceOverride={amount:s.price.toFixed(2),currencyCode:'USD'};
 const input={email,tags:[TAG,WEB_TAG],customAttributes,note:'Revivé Dance Studio event: The Judge’s Eye registration from rootsandwisdomstudio.com',lineItems:[line]};
 if(option.lesson)input.reserveInventoryUntil=new Date(now.getTime()+HOLD_MINUTES*60000).toISOString();
 const res=(await gql(`mutation($input:DraftOrderInput!){draftOrderCreate(input:$input){draftOrder{id invoiceUrl} userErrors{field message}}}`,{input})).draftOrderCreate;
 if(res.userErrors.length)throw new RegistrationError('Shopify: '+res.userErrors.map(e=>e.message).join('; '),502);
 if(option.lesson){
  // Two people can pick the same time in the same moment. The earlier draft keeps it.
  const mine=res.draftOrder.id,after=await snapshot(gql,now);
  const ahead=after.taken.filter(t=>t.id!==mine&&(t.kind==='order'||num(t.id)<num(mine)));
  if(ahead.some(t=>t.slot===slot)||ahead.length>=SLOTS.length){
   await remove(gql,mine);
   throw new RegistrationError('That lesson time was just taken. Please choose another.',409);
  }
 }
 return {checkoutUrl:res.draftOrder.invoiceUrl};
}
