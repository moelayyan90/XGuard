import { previewRequest } from './trust/preview.js';
import XGuard from './live-entry.js';
import handler from './live-handler.js';
import { intelligenceSurface } from './intelligence/surface.js';

export * from './live-entry.js';

export default class PaidXGuard extends XGuard {
  fetch(request) {
    const normalized=previewRequest(request,this.env);
    if(!normalized)return new Response('Preview route unavailable',{status:421});
    return intelligenceSurface(normalized, this.env, this.ctx, handler.fetch);
  }
}
