import { previewRequest, stagingResponse } from './trust/preview.js';
import XGuard from './live-entry.js';
import handler from './live-handler.js';
import { intelligenceSurface } from './intelligence/surface.js';

export * from './live-entry.js';

export default class PaidXGuard extends XGuard {
  fetch(request) {
    const normalized=previewRequest(request,this.env);
    if(!normalized)return this.env.XGUARD_READ_ONLY_STAGE==='1'
      ? Response.json({error:'read_only_staging'},{status:403,headers:{'cache-control':'no-store','x-robots-tag':'noindex'}})
      : new Response('Preview route unavailable',{status:421});
    if(this.env.XGUARD_READ_ONLY_STAGE==='1' && request.method!=='HEAD')
      return intelligenceSurface(normalized, this.env, this.ctx, handler.fetch).then(stagingResponse);
    return intelligenceSurface(normalized, this.env, this.ctx, handler.fetch);
  }
}
