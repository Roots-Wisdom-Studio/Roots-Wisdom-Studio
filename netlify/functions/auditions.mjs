import { getStore, getDeployStore } from '@netlify/blobs';
import { createAuditions, signupAlert } from '../../server/auditions.mjs';
// Luis's list opens with AUDITIONS_ADMIN_PIN, or the Art of Salsa admin PIN when that is not set.
export default async function handler(request){
 const production=['rootsandwisdomstudio.com','www.rootsandwisdomstudio.com','majestic-paletas-4fdb52.netlify.app'].includes(new URL(request.url).hostname);
 const blob=production?getStore({name:'dance-auditions-v1',consistency:'strong'}):getDeployStore({name:'dance-auditions-preview-v1',consistency:'strong'});
 const store={get:key=>blob.get(key,{type:'json'}),set:(key,data)=>blob.setJSON(key,data),delete:key=>blob.delete(key),keys:async()=>(await blob.list()).blobs.map(b=>b.key)};
 // Emails hello@rootsandwisdomstudio.com through the same Formspree form as the booking page.
 const notify=async signup=>{
  if(!production)return;
  const result=await fetch('https://formspree.io/f/xvzlyejn',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json',Referer:'https://rootsandwisdomstudio.com/auditions'},body:JSON.stringify(signupAlert(signup)),signal:AbortSignal.timeout(6000)});
  if(!result.ok)console.error('Audition alert not accepted',result.status);
 };
 return createAuditions({store,notify,pin:process.env.AUDITIONS_ADMIN_PIN||process.env.SALSA_ADMIN_PIN})(request);
}
export const config={path:'/api/auditions/*',rateLimit:{action:'rate_limit',aggregateBy:['ip','domain'],windowSize:60,windowLimit:40}};
