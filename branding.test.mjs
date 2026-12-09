import test from 'node:test';
import assert from 'node:assert/strict';
import {validBrandingImage} from './branding.mjs';
const png=(w,h)=>{const b=Buffer.alloc(24);Buffer.from('89504e470d0a1a0a','hex').copy(b);b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);return b;};
test('aceita somente tamanhos e destinos de identidade visual permitidos',()=>{
  assert.equal(validBrandingImage(png(800,200),'logo'),true);
  assert.equal(validBrandingImage(png(800,200),'access-logo'),true);
  assert.equal(validBrandingImage(png(512,512),'icon'),true);
  assert.equal(validBrandingImage(png(800,200),'icon'),false);
  assert.equal(validBrandingImage(png(0,200),'logo'),false);
  assert.equal(validBrandingImage(png(2401,200),'logo'),false);
  assert.equal(validBrandingImage(png(512,512),'../users'),false);
  assert.equal(validBrandingImage(Buffer.from('<svg>'), 'logo'),false);
  assert.equal(validBrandingImage(Buffer.alloc(4*1024*1024),'logo'),false);
});
