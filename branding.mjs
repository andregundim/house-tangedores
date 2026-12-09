import multer from 'multer';
import { readValue, writeValue } from './db.mjs';
import { saveMedia, serveMedia } from './storage.mjs';

export const brandingKinds = ['logo', 'access-logo', 'icon'];
export function validBrandingImage(buffer, kind) {
  if (!brandingKinds.includes(kind) || !buffer || buffer.length < 24 || buffer.length > 3 * 1024 * 1024) return false;
  if (buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return false;
  const width=buffer.readUInt32BE(16), height=buffer.readUInt32BE(20);
  return width>0 && height>0 && width<=2400 && height<=2400 && (kind!=='icon' || (width===512 && height===512));
}
export function installBrandingRoutes(app, requireAdmin) {
  const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:3*1024*1024,files:1}});
  const config=async()=>Object.fromEntries(await Promise.all(brandingKinds.map(async kind=>{
    const item=await readValue('branding:'+kind,null);
    return [kind,item?'/api/branding/'+kind+'?v='+encodeURIComponent(item.updatedAt):''];
  })));
  // Apenas os logotipos públicos: necessários antes do login e da aprovação.
  app.get('/api/branding/config',async(_req,res)=>res.json(await config()));
  app.get('/api/branding/manifest',async(_req,res)=>{
    const current=await config();
    res.json({name:'HOUSE Tangedores',short_name:'HOUSE',lang:'pt-BR',start_url:'/',display:'standalone',background_color:'#ffffff',theme_color:'#262626',icons:current.icon?[{src:current.icon,sizes:'512x512',type:'image/png',purpose:'any'}]:[{src:'/brand/house-icon-192.png',sizes:'192x192',type:'image/png'},{src:'/brand/house-icon-512.png',sizes:'512x512',type:'image/png'}]});
  });
  app.get('/api/branding/:kind',async(req,res,next)=>{
    if(!brandingKinds.includes(req.params.kind))return res.sendStatus(404);
    const item=await readValue('branding:'+req.params.kind,null);
    if(!item?.path?.startsWith('/media/branding/'))return res.sendStatus(404);
    req.params={kind:'branding',file:item.path.split('/').at(-1)};
    await serveMedia(req,res);
  });
  app.post('/api/admin/branding/:kind',requireAdmin,upload.single('image'),async(req,res)=>{
    if(!validBrandingImage(req.file?.buffer,req.params.kind))return res.status(400).json({error:'Use uma imagem PNG de até 3 MB. O ícone deve ter 512 × 512 pixels.'});
    const path=await saveMedia('branding','.png',req.file.buffer,'image/png');
    await writeValue('branding:'+req.params.kind,{path,updatedAt:new Date().toISOString()});
    res.json(await config());
  });
}
