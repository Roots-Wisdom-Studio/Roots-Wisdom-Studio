// Couture Dance Alliance team auditions: saves sign-ups and serves Luis's private list.
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import agreements from './agreements.json' with { type: 'json' };
export class AuditionError extends Error{constructor(message,status=400){super(message);this.status=status;}}
export const DATES=[
 {value:'Wed, January 6, 8:30 PM',closes:'2027-01-06T20:30:00-08:00'},
 {value:'Mon, January 11, 7:30 PM',closes:'2027-01-11T19:30:00-08:00'},
];
export const CHOICES={
 team:['Just Couture: I want to train','Couture Dance: I want to train with the performance team'],
 perform:['Yes, I want to perform','No, I only want to train','Not sure yet'],
 years:['New to salsa','Under 1 year','1–2 years','3+ years'],
 timing:['On1','On2','Both','Not sure'],
 classes:['6:30 class','7:30 class','Both','Not yet'],
 experience:['Yes','No'],
 weekly:['Monday', 'Wednesday', 'Either day'],
 commit:['Yes, 6 months or longer', 'Yes, 3 months', 'Not sure yet'],
};
// The studio's Salsa waiver, word for word, with auditions and team rehearsals added to the covered activities.
const SALSA=agreements.Salsa,COVERS='Salsa classes, private lessons,';
if(!SALSA.sections[0].text.startsWith(COVERS))throw Error('The Salsa waiver changed; review the audition waiver.');
const sections=SALSA.sections.map((s,i)=>i?s:{...s,text:s.text.replace(COVERS,'Salsa classes, dance team auditions, team training and rehearsals, private lessons,')});
const waiver={title:'Salsa Dance Team Participant Waiver',version:'RW-2026-12-29-SALSA-TEAM-1',entity:SALSA.entity,address:SALSA.address,sections};
export const WAIVER={...waiver,sha256:createHash('sha256').update(JSON.stringify(waiver)).digest('hex')};
const sameName=(a,b)=>[a,b].map(n=>n.normalize('NFKC').toLowerCase().replace(/\s+/g,' ')).every((n,i,l)=>n===l[0]);
const REQUIRED={team:'Choose a team',years:'Tell us how long you have danced salsa'};
export const DECISIONS=['','Training team','Performance team','Follow up','Not this time'];
const ID=/^[0-9]{13}-[a-f0-9-]{36}$/;
const clean=(v,max)=>String(v??'').trim().slice(0,max);

export function validate(body,now=new Date()){
 const s={name:clean(body.name,100),phone:clean(body.phone,40),email:clean(body.email,200),video:clean(body.video,500),notes:clean(body.notes,1000),goalShort:clean(body.goalShort,500),goalLong:clean(body.goalLong,500)};
 if(!s.name)throw new AuditionError('Please enter your name');
 const digits=s.phone.replace(/\D/g,'').length;
 if(digits<10||digits>15)throw new AuditionError('Please enter your cell phone with area code');
 if(s.email&&!/^\S+@\S+\.\S+$/.test(s.email))throw new AuditionError('Please check your email address');
 if(body.adult!==true)throw new AuditionError('You need to be 18 or older to sign up');
 const date=DATES.find(d=>d.value===body.date);
 if(!date)throw new AuditionError('Choose an audition date');
 if(now>=new Date(date.closes))throw new AuditionError('Sign-up for that date has closed.',409);
 s.date=date.value;
 for(const [key,options] of Object.entries(CHOICES)){
  const v=clean(body[key],100);
  if(!v&&REQUIRED[key])throw new AuditionError(REQUIRED[key]);
  if(v&&!options.includes(v))throw new AuditionError('Please choose one of the listed answers');
  s[key]=v;
 }
 s.emergencyName=clean(body.emergencyName,100);s.emergencyPhone=clean(body.emergencyPhone,40);
 const emergencyDigits=s.emergencyPhone.replace(/\D/g,'').length;
 if(!s.emergencyName||emergencyDigits<10||emergencyDigits>15)throw new AuditionError('Please enter an emergency contact name and phone number');
 if(body.waiverAccepted!==true)throw new AuditionError('Please read and accept the waiver');
 if(body.waiverHash!==WAIVER.sha256)throw new AuditionError('The waiver was updated. Please reload the page and read it again.',409);
 const signature=clean(body.signature,100);
 if(!sameName(signature,s.name))throw new AuditionError('Your signature needs to match your full name at the top of the form');
 s.waiver={signature,signedAt:now.toISOString(),version:WAIVER.version,sha256:WAIVER.sha256,agreement:WAIVER};
 return s;
}

const json=(obj,status=200)=>new Response(JSON.stringify(obj),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const pinOk=(given,pin)=>{const a=Buffer.from(String(given||'')),b=Buffer.from(pin||'');return b.length>=6&&a.length===b.length&&timingSafeEqual(a,b);};
async function readBody(request){
 const text=await request.text();
 if(text.length>20000)throw new AuditionError('That is too long',413);
 try{const b=JSON.parse(text);if(b&&typeof b==='object')return b;}catch{}
 throw new AuditionError('Please try again');
}

// The email sent to the studio for each new sign-up. Emergency contact and waiver details stay in the private list.
export const signupAlert=s=>({
 _subject:`New audition sign-up: ${s.name}, ${s.date}`,...(s.email?{_replyto:s.email,Email:s.email}:{}), // Formspree refuses an Email field that is not an address
 Name:s.name,Phone:s.phone,Audition:s.date,Team:s.team,'Salsa experience':s.years,
 Performing:s.perform||'Not answered',Notes:s.notes||'None','Full list':'https://rootsandwisdomstudio.com/auditions-list',
});

// store: {get(key), set(key,data), delete(key), keys()}
export function createAuditions({store,pin,clock=()=>new Date(),notify=async()=>{}}){
 const list=async()=>{
  const all=await Promise.all((await store.keys()).map(k=>store.get(k)));
  return {decisions:DECISIONS,dates:DATES.map(d=>d.value),signups:all.filter(Boolean).map(({waiver:{agreement,...waiver}={},...s})=>({...s,waiver})).sort((a,b)=>b.receivedAt.localeCompare(a.receivedAt))};
 };
 return async request=>{
  const route=request.method+' '+new URL(request.url).pathname.replace(/^\/api\/auditions\/?/,'').replace(/\/$/,'');
  try{
   if(route==='GET dates')return json({dates:DATES.map(d=>({value:d.value,open:clock()<new Date(d.closes)}))});
   if(route==='GET waiver')return json(WAIVER);
   if(route==='POST signup'){
    const body=await readBody(request);
    if(clean(body.website,10))return json({ok:true}); // hidden field that only spam bots fill in
    const now=clock(),signup=validate(body,now),id=now.getTime()+'-'+randomUUID();
    await store.set(id,{id,receivedAt:now.toISOString(),decision:'',...signup});
    try{await notify(signup);}catch{console.error('Audition alert could not be sent; the sign-up is saved.');}
    return json({ok:true,date:signup.date,signature:signup.waiver.signature,signedAt:signup.waiver.signedAt},201);
   }
   if(route.split(' ')[1].startsWith('admin')){
    if(!pinOk(request.headers.get('x-admin-pin'),pin))return json({error:'That PIN is not right'},401);
    if(route==='GET admin')return json(await list());
    const body=await readBody(request);
    if(!ID.test(body.id||''))throw new AuditionError('Sign-up not found',404);
    if(route==='POST admin/remove'){await store.delete(body.id);return json(await list());}
    if(route==='POST admin/decision'){
     if(!DECISIONS.includes(body.decision))throw new AuditionError('Choose one of the listed decisions');
     const record=await store.get(body.id);if(!record)throw new AuditionError('Sign-up not found',404);
     await store.set(body.id,{...record,decision:body.decision});return json(await list());
    }
   }
   return json({error:'Not found'},404);
  }catch(e){
   if(e instanceof AuditionError)return json({error:e.message},e.status);
   console.error('Auditions error',e);return json({error:'Something went wrong, and your sign-up was not saved. Please try again, or text Luis at 415-203-3486.'},502);
  }
 };
}
