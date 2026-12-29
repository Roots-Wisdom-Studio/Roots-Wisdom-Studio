import { getStore, getDeployStore } from '@netlify/blobs';
import { createAuditions } from '../../server/auditions.mjs';
// Luis's list opens with AUDITIONS_ADMIN_PIN, or the Art of Salsa admin PIN when that is not set.
export default async function handler(request){
 const production=['rootsandwisdomstudio.com','www.rootsandwisdomstudio.com','majestic-paletas-4fdb52.netlify.app'].includes(new URL(request.url).hostname);
 const blob=production?getStore({name:'dance-auditions-v1',consistency:'strong'}):getDeployStore({name:'dance-auditions-preview-v1',consistency:'strong'});
 const store={get:key=>blob.get(key,{type:'json'}),set:(key,data)=>blob.setJSON(key,data),delete:key=>blob.delete(key),keys:async()=>(await blob.list()).blobs.map(b=>b.key)};
 return createAuditions({store,pin:process.env.AUDITIONS_ADMIN_PIN||process.env.SALSA_ADMIN_PIN})(request);
}
export const config={path:'/api/auditions/*',rateLimit:{action:'rate_limit',aggregateBy:['ip','domain'],windowSize:60,windowLimit:40}};
