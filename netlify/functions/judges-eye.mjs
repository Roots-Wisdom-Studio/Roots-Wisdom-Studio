import { shopifyClient } from '../../server/salsa.mjs';
import { publicOptions, checkout, RegistrationError } from '../../server/judges-eye.mjs';
// Uses the same Shopify keys as The Art of Salsa. They live only in Netlify environment variables.
const gql=shopifyClient({store:process.env.SHOPIFY_STORE,clientId:process.env.SHOPIFY_CLIENT_ID,clientSecret:process.env.SHOPIFY_CLIENT_SECRET,token:process.env.SHOPIFY_ADMIN_TOKEN});
const json=(obj,status=200)=>new Response(JSON.stringify(obj),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export default async function handler(request){
 const route=request.method+' '+new URL(request.url).pathname.replace(/^\/api\/judges-eye\/?/,'').replace(/\/$/,'');
 try{
  if(!process.env.SHOPIFY_STORE||!(process.env.SHOPIFY_CLIENT_SECRET||process.env.SHOPIFY_ADMIN_TOKEN))throw new RegistrationError('Registration is not connected to Shopify yet.',503);
  if(route==='GET options')return json(await publicOptions({gql}));
  if(route==='POST checkout')return json(await checkout({gql,body:(await request.json().catch(()=>null))||{}}));
  return json({error:'Not found'},404);
 }catch(e){
  if(e instanceof RegistrationError&&e.status<500)return json({error:e.message},e.status);
  console.error('Judge’s Eye error',e);return json({error:'Something went wrong. Please try again in a moment, or text Luis at 415-203-3486.'},502);
 }
}
export const config={path:'/api/judges-eye/*',rateLimit:{action:'rate_limit',aggregateBy:['ip','domain'],windowSize:60,windowLimit:60}};
