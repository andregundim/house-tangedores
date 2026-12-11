import {userRoles,primaryRole,accessHasRole,hasUserRole} from './src/roles.js';
import {proposedSong,reviewConflict} from './src/song-review.js';
import {readCifraClub} from './cifraclub.mjs';
import {installBrandingRoutes} from './branding.mjs';
import {notificationVisible} from './src/notification-access.js';
import {dedupeSongs,normalizedSongTitle} from './src/song-tools.js';
import express from 'express';
import multer from 'multer';
import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { createRequire } from 'node:module';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { OfficeParser } from 'officeparser';
import { handleUpload } from '@vercel/blob/client';
import { requestContext, readCollection, writeCollection, readValue, writeValue, createSession, findSession, deleteSession, hitRateLimit, logImportError } from './db.mjs';
import { storageMode, saveMedia, registerUploadedBlob, deleteMedia, serveMedia, fetchBlobBuffer, deleteBlob } from './storage.mjs';

const require = createRequire(import.meta.url);
const LegacyPpt = require('ppt-to-text');
const root = dirname(fileURLToPath(import.meta.url));
const app = express();
// Na Vercel cada requisição tem limite de 4,5 MB; arquivos maiores vão direto do
// navegador para o Blob (rota /api/blob/upload). O envio pelo servidor continua
// disponível para uso local.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 80 * 1024 * 1024, files: 12 } });
const audioUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024, files: 1 } });
const profileUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const lessonMediaUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 80 * 1024 * 1024, files: 1 } });
const port = Number(process.env.PORT || 4174);
const scrypt = promisify(scryptCallback);
app.set('trust proxy', 1);
app.use(requestContext);
app.use((req,res,next)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  if(req.path.startsWith('/api/'))res.setHeader('Cache-Control','no-store');
  next();
});

function clientIp(req){return String(req.headers['x-real-ip']||req.ip||'').split(',')[0].trim();}
function rateLimit(max,windowMs){
  return async (req,res,next)=>{
    try{
      if(!await hitRateLimit(`${clientIp(req)}:${req.path}`,max,windowMs))return res.status(429).json({error:'Muitas tentativas. Aguarde alguns minutos e tente novamente.'});
      next();
    }catch(error){next(error);}
  };
}
const loginRateLimit=rateLimit(12,15*60*1000);
const registrationRateLimit=rateLimit(5,60*60*1000);

const tokenHash=token=>createHash('sha256').update(String(token)).digest('hex');
async function readAdminRecord(){return readValue('admin',null);}

function requestCookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map((part) => {
    const cut = part.indexOf('=');
    if (cut < 0) return ['', ''];
    return [part.slice(0, cut).trim(), decodeURIComponent(part.slice(cut + 1).trim())];
  }).filter(([key]) => key));
}

function setAdminCookie(req, res, token) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `cifras_admin=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${secure}`);
}

function setMemberCookie(req,res,token){
  const secure=req.secure||req.headers['x-forwarded-proto']==='https'?'; Secure':'';
  res.setHeader('Set-Cookie',`cifras_member=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${secure}`);
}

async function accessForRequest(req) {
  if(req._access)return req._access;
  const token = requestCookies(req).cifras_admin;
  if (token && await findSession(tokenHash(token),'admin')) return (req._access={role:'admin',legacyAdmin:true,user:null});
  const memberToken=requestCookies(req).cifras_member;
  const memberSession=memberToken&&await findSession(tokenHash(memberToken),'member');
  if(!memberSession)return (req._access={role:'anonymous',user:null});
  const user=(await readUsers()).find(item=>item.id===memberSession.userId);
  return (req._access={role:primaryRole(user),roles:userRoles(user),user:user || null,legacyAdmin:false});
}

async function requireAdmin(req, res, next) {
  const access=await accessForRequest(req);
  if(!accessHasRole(access,'admin')){
    return res.status(403).json({ error: 'Ação disponível apenas para administradores.' });
  }
  req.access=access;
  next();
}

async function requireMember(req,res,next){
  const access=await accessForRequest(req);
  if(!accessHasRole(access,'member','editor','minister','student','admin'))return res.status(403).json({error:'Seu cadastro ainda não foi liberado por um administrador.'});
  req.access=access;
  next();
}

async function requireSongEditor(req,res,next){
  const access=await accessForRequest(req);
  if(!accessHasRole(access,'editor','admin'))return res.status(403).json({error:'Ação disponível apenas para administradores e editores de música.'});
  req.access=access;
  next();
}

async function passwordMatches(password) {
  const adminRecord=await readAdminRecord();
  if (!adminRecord) return false;
  const derived = await scrypt(String(password || ''), Buffer.from(adminRecord.salt, 'hex'), 64);
  const expected = Buffer.from(adminRecord.hash, 'hex');
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

async function startAdminSession(req, res) {
  const token = randomBytes(32).toString('hex');
  await createSession(tokenHash(token), 'admin', null, Date.now() + 8 * 60 * 60 * 1000);
  setAdminCookie(req, res, token);
}

async function readUsers(){return readCollection('users');}
async function writeUsers(users){await writeCollection('users',users);}
function publicUser(user){return user?{id:user.id,name:user.name,email:user.email,instruments:user.instruments,studentInstrument:user.studentInstrument||'',lessonAccess:Boolean(user.lessonAccess||hasUserRole(user,'student')),photoUrl:user.photoUrl||'',roles:userRoles(user),role:primaryRole(user),theme:['light','dark','system'].includes(user.theme)?user.theme:'system',createdAt:user.createdAt,lastLoginAt:user.lastLoginAt || null}:null;}
async function memberPasswordMatches(user,password){
  const derived=await scrypt(String(password||''),Buffer.from(user.salt,'hex'),64);
  const expected=Buffer.from(user.hash,'hex');
  return derived.length===expected.length&&timingSafeEqual(derived,expected);
}
async function startMemberSession(req,res,user){
  const token=randomBytes(32).toString('hex');
  await createSession(tokenHash(token),'member',user.id,Date.now()+30*24*60*60*1000);
  setMemberCookie(req,res,token);
}

function passwordPolicyError(password){
  const value=String(password||'');
  if(value.length<8)return 'A senha deve ter no mínimo 8 caracteres.';
  if(!/[A-Z]/.test(value))return 'A senha deve conter pelo menos uma letra maiúscula.';
  if(!/\d/.test(value))return 'A senha deve conter pelo menos um número.';
  if(!/[^A-Za-z0-9]/.test(value))return 'A senha deve conter pelo menos um caractere especial.';
  return '';
}
async function passwordRecord(password){
  const salt=randomBytes(16),hash=await scrypt(String(password),salt,64);
  return {salt:salt.toString('hex'),hash:Buffer.from(hash).toString('hex')};
}

async function readRequests(){return readCollection('requests',{newestFirst:true});}
async function writeRequests(items){await writeCollection('requests',items);}

// "actions" antigo = {practice:{dono:[...]}, events:[...]}; agora em duas tabelas.
async function readActions(){
  const [practiceRows,events]=await Promise.all([readCollection('practice'),readCollection('events')]);
  return {practice:Object.fromEntries(practiceRows.map(row=>[row.id,Array.isArray(row.list)?row.list:[]])),events};
}
async function writeActions(data){
  await writeCollection('events',Array.isArray(data?.events)?data.events:[]);
  await writeCollection('practice',Object.entries(data?.practice||{}).map(([id,list])=>({id,list})));
}
async function readNotifications(){return readCollection('notifications',{newestFirst:true});}
async function writeNotifications(items){await writeCollection('notifications',items);}
async function readAudit(){return readCollection('audit',{newestFirst:true});}
async function writeAudit(items){await writeCollection('audit',items);}
function actorFromAccess(access){return access?.user?{id:access.user.id,name:access.user.name}:{id:'legacy-admin',name:'Administrador'};}
function auditChanges(entityType,before,after){
  if(!before&&!after)return [];
  if(entityType==='song'){
    const fields=[['title','Título'],['text','Letra'],['chords','Cifras'],['parts','Partes da música'],['bold','Formatação'],['originalKey','Tom original'],['bpm','BPM'],['notes','Comentários e orientações'],['needsReview','Marcação de revisão'],['audio','Áudio']];
    return fields.filter(([key])=>JSON.stringify(before?.[key]??null)!==JSON.stringify(after?.[key]??null)).map(([,label])=>label);
  }
  if(entityType==='event')return ['type','description','location','date','serviceTime','rehearsalAt','ministerId','songIds','songKeys','songCategories','assignments','attendance'].filter(key=>JSON.stringify(before?.[key]??null)!==JSON.stringify(after?.[key]??null)).map(key=>({type:'Tipo',description:'Descrição',location:'Local',date:'Data',serviceTime:'Horário',rehearsalAt:'Ensaio',ministerId:'Direção',songIds:'Lista de músicas',songKeys:'Tons',songCategories:'Categorias das músicas',assignments:'Escala',attendance:'Presenças'})[key]);
  if(entityType==='lesson')return ['order','title','description','requiresPractical','materials','quiz'].filter(key=>JSON.stringify(before?.[key]??null)!==JSON.stringify(after?.[key]??null)).map(key=>({order:'Ordem',title:'Título da aula',description:'Descrição',requiresPractical:'Exige prova prática',materials:'Materiais',quiz:'Quiz'})[key]);
  return [];
}
async function addAudit(access,action,entityType,entityId,label,before=null,after=null){
  const items=await readAudit();
  items.unshift({id:randomUUID(),at:new Date().toISOString(),actor:actorFromAccess(access),action,entityType,entityId,label:String(label||''),changes:auditChanges(entityType,before,after),before,after});
  await writeAudit(items.slice(0,2000));
}
async function addNotification(type,title,message,entityId='',recipientIds=null,targetPage='',targetId=''){
  const items=await readNotifications();
  items.unshift({id:randomUUID(),type,title,message,entityId,targetPage,targetId,recipientIds:Array.isArray(recipientIds)&&recipientIds.length?[...new Set(recipientIds)]:undefined,createdAt:new Date().toISOString(),readBy:[]});
  await writeNotifications(items.slice(0,500));
}
function actionOwner(access){return access.user?.id || 'legacy-admin';}
function eventExpiry(dateKey){
  const match=String(dateKey).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(!match)return null;
  const [,year,month,day]=match;
  const date=new Date(Date.UTC(Number(year),Number(month)-1,Number(day)));
  if(date.getUTCFullYear()!==Number(year)||date.getUTCMonth()!==Number(month)-1||date.getUTCDate()!==Number(day))return null;
  return new Date(Date.UTC(Number(year),Number(month)-1,Number(day),26,59,59,999)).toISOString();
}

async function readSongs() { return readCollection('songs'); }
async function readChords() { return readValue('chords', {}); }
async function writeChords(chords) { await writeValue('chords', chords); }
async function writeSongs(songs) { await writeCollection('songs', songs); }
// (A padronização dos títulos em maiúsculas, que rodava ao iniciar, agora é feita na migração.)

function normalizeYouTubeUrl(value){
  const raw=String(value||'').trim();if(!raw)return '';
  try{const url=new URL(raw);const host=url.hostname.replace(/^www\./,'').toLowerCase();let id='';
    if(host==='youtu.be')id=url.pathname.slice(1).split(/[/?#]/)[0];
    else if(host==='youtube.com'||host==='m.youtube.com')id=url.searchParams.get('v')||url.pathname.match(/\/embed\/([^/?#]+)/)?.[1]||'';
    return /^[A-Za-z0-9_-]{6,20}$/.test(id)?'https://www.youtube.com/watch?v='+id:'';
  }catch{return '';}
}

function cleanText(value) {
  return String(value || '').replace(/\r\n/g, '\n').replace(/\u0000/g, '').trim();
}

function titleFromName(name) {
  return basename(String(name || 'Música')).replace(/\.[^.]+$/, '').replace(/^\d+[.\s_-]*/, '').trim() || 'Música sem título';
}

async function extract(file) {
  const extension = extname(file.originalname).toLowerCase();
  let text = '';
  let pages = [];
  if (extension === '.ppt') {
    const slides = LegacyPpt.utils.to_text(LegacyPpt.readBuffer(file.buffer));
    pages = Array.isArray(slides) ? slides.map(cleanText) : [];
    text = pages.filter(Boolean).join('\n\n');
  } else {
    const fileType = extension.slice(1);
    const ast = await OfficeParser.parseOffice(file.buffer, { fileType });
    const output = await ast.to('text');
    text = cleanText(output?.value ?? output);
    if (fileType === 'pptx') pages = text.split(/\n\s*\n/).map(cleanText).filter(Boolean);
  }
  if (!text) {
    const reason = extension === '.pdf'
      ? 'Este PDF parece ser uma digitalização sem texto selecionável. Digite ou cole o conteúdo no editor.'
      : 'Não foi encontrado texto legível neste arquivo. Você pode inserir o conteúdo manualmente.';
    return { error: reason };
  }
  return {
    title: titleFromName(file.originalname),
    text,
    pages,
    sourceName: basename(file.originalname),
    sourceType: extension.slice(1),
    relativePath: file.originalname,
  };
}

app.use(express.json({ limit: '2mb' }));
app.use((error,req,res,next)=>{
  if(error instanceof SyntaxError&&error.status===400&&'body' in error)return res.status(400).json({error:'Os dados enviados não puderam ser lidos. Atualize o aplicativo e tente novamente.'});
  next(error);
});
app.get('/api/health', async (_req, res) => {
  let database = 'ok';
  try { await readValue('health-check', null); } catch { database = 'indisponível'; }
  res.status(database === 'ok' ? 200 : 503).json({ ok: database === 'ok', storage: storageMode, database });
});
app.get('/api/auth/state', async (req, res) => {
  const access=await accessForRequest(req);
  res.json({ setupRequired: !await readAdminRecord(), authenticated: accessHasRole(access,'admin') });
});
app.post('/api/auth/setup', loginRateLimit, async (req, res) => {
  if (await readAdminRecord()) return res.status(409).json({ error: 'O administrador já foi configurado. Entre com a senha existente.' });
  const password = String(req.body?.password || '');
  const policyError=passwordPolicyError(password);
  if (policyError) return res.status(400).json({ error: policyError });
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  await writeValue('admin', { salt: salt.toString('hex'), hash: Buffer.from(hash).toString('hex'), createdAt: new Date().toISOString() });
  await startAdminSession(req, res);
  res.status(201).json({ authenticated: true });
});
app.post('/api/auth/login', loginRateLimit, async (req, res) => {
  if (!await readAdminRecord()) return res.status(409).json({ error: 'Configure o primeiro administrador antes de entrar.' });
  if (!await passwordMatches(req.body?.password)) return res.status(401).json({ error: 'Senha incorreta.' });
  await startAdminSession(req, res);
  res.json({ authenticated: true });
});
app.post('/api/auth/logout', async (req, res) => {
  const token = requestCookies(req).cifras_admin;
  if (token) await deleteSession(tokenHash(token));
  res.setHeader('Set-Cookie', 'cifras_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  res.status(204).end();
});
app.get('/api/account/state',async(req,res)=>{
  const token=requestCookies(req).cifras_member;
  const session=token&&await findSession(tokenHash(token),'member');
  if(!session)return res.json({authenticated:false,user:null});
  const user=(await readUsers()).find(item=>item.id===session.userId);
  res.json({authenticated:Boolean(user),user:publicUser(user)});
});
const memberFunctions=new Set(['violao','piano','guitarra','baixo','bateria','voz','apoio','ministro']);
app.post('/api/account/register',registrationRateLimit,async(req,res)=>{
  const name=String(req.body?.name||'').trim().replace(/\s+/g,' ');
  const email=String(req.body?.email||'').trim().toLocaleLowerCase('pt-BR');
  const password=String(req.body?.password||'');
  const instruments=[...new Set((Array.isArray(req.body?.instruments)?req.body.instruments:[]).filter(item=>memberFunctions.has(item)))];
  if(name.split(' ').filter(Boolean).length<2)return res.status(400).json({error:'Informe nome e sobrenome.'});
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return res.status(400).json({error:'Informe um e-mail válido.'});
  if(String(req.body?.passwordConfirm??password)!==password)return res.status(400).json({error:'A confirmação da senha não coincide.'});
  const policyError=passwordPolicyError(password);if(policyError)return res.status(400).json({error:policyError});
  if(!instruments.length)return res.status(400).json({error:'Marque pelo menos um instrumento ou voz.'});
  const users=await readUsers();
  if(users.some(user=>user.email===email))return res.status(409).json({error:'Este e-mail já possui cadastro.'});
  const salt=randomBytes(16),hash=await scrypt(password,salt,64);
  const now=new Date().toISOString();
  const user={id:randomUUID(),name,email,instruments,role:'pending',theme:'system',salt:salt.toString('hex'),hash:Buffer.from(hash).toString('hex'),createdAt:now,lastLoginAt:now};
  users.push(user);await writeUsers(users);await startMemberSession(req,res,user);
  res.status(201).json({authenticated:true,user:publicUser(user)});
});
app.post('/api/account/login',loginRateLimit,async(req,res)=>{
  const email=String(req.body?.email||'').trim().toLocaleLowerCase('pt-BR');
  const users=await readUsers();
  const user=users.find(item=>item.email===email);
  if(!user||!await memberPasswordMatches(user,req.body?.password))return res.status(401).json({error:'E-mail ou senha incorretos.'});
  user.lastLoginAt=new Date().toISOString();
  await writeUsers(users);
  await startMemberSession(req,res,user);
  res.json({authenticated:true,user:publicUser(user)});
});
app.post('/api/account/logout',async(req,res)=>{
  const token=requestCookies(req).cifras_member;
  if(token)await deleteSession(tokenHash(token));
  res.setHeader('Set-Cookie','cifras_member=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  res.status(204).end();
});
app.patch('/api/account/profile',requireMember,profileUpload.single('photo'),async(req,res)=>{
  const users=await readUsers(),user=users.find(item=>item.id===req.access.user?.id);
  if(!user)return res.status(404).json({error:'Usuário não encontrado.'});
  let requested=[];
  try{requested=JSON.parse(String(req.body?.instruments||'[]'));}catch{return res.status(400).json({error:'Não foi possível ler as funções selecionadas.'});}
  const instruments=[...new Set((Array.isArray(requested)?requested:[]).filter(item=>memberFunctions.has(item)))];
  if(!instruments.length)return res.status(400).json({error:'Selecione pelo menos um instrumento ou função.'});
  const extensions={'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp'};
  let newPhotoUrl='';
  if(req.file){
    const extension=extensions[req.file.mimetype];
    if(!extension)return res.status(415).json({error:'Use uma foto JPG, PNG ou WebP.'});
    newPhotoUrl=await saveMedia('profiles',extension,req.file.buffer,req.file.mimetype);
  }else if(req.body?.photoBlobUrl){
    const uploaded=await registerUploadedBlob('profiles',req.body.photoBlobUrl).catch(()=>null);
    if(!uploaded||!extensions[uploaded.contentType])return res.status(415).json({error:'Use uma foto JPG, PNG ou WebP de até 5 MB.'});
    newPhotoUrl=uploaded.path;
  }
  if(newPhotoUrl){
    const previous=user.photoUrl;
    user.photoFile=basename(newPhotoUrl);user.photoUrl=newPhotoUrl;
    if(previous&&previous!==newPhotoUrl)await deleteMedia(previous);
  }
  const email=String(req.body?.email||user.email).trim().toLocaleLowerCase('pt-BR');
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return res.status(400).json({error:'Informe um e-mail válido.'});
  if(users.some(item=>item.id!==user.id&&item.email===email))return res.status(409).json({error:'Este e-mail já está sendo usado.'});
  const newPassword=String(req.body?.newPassword||'');
  if(newPassword){
    if(!await memberPasswordMatches(user,req.body?.currentPassword))return res.status(401).json({error:'Informe a senha atual corretamente.'});
    if(String(req.body?.passwordConfirm||'')!==newPassword)return res.status(400).json({error:'A confirmação da nova senha não coincide.'});
    const policyError=passwordPolicyError(newPassword);if(policyError)return res.status(400).json({error:policyError});
    Object.assign(user,await passwordRecord(newPassword));
  }
  user.email=email;user.instruments=instruments;user.profileUpdatedAt=new Date().toISOString();
  await writeUsers(users);res.json(publicUser(user));
});

app.patch('/api/account/theme',requireMember,async(req,res)=>{
  const theme=String(req.body?.theme||'');
  if(!['light','dark','system'].includes(theme))return res.status(400).json({error:'Tema inválido.'});
  const users=await readUsers(),user=users.find(item=>item.id===req.access.user?.id);
  if(!user)return res.status(404).json({error:'Usuário não encontrado.'});
  user.theme=theme;user.profileUpdatedAt=new Date().toISOString();
  await writeUsers(users);res.json(publicUser(user));
});

app.get('/api/admin/users',requireAdmin,async(_req,res)=>{
  const users=(await readUsers()).map(publicUser).sort((a,b)=>{
    const order={pending:0,student:1,member:2,minister:3,editor:4,admin:5};
    return (order[a.role]??9)-(order[b.role]??9)||String(a.name).localeCompare(String(b.name),'pt-BR');
  });
  res.json(users);
});
app.patch('/api/admin/users/:id',requireAdmin,async(req,res)=>{
  const users=await readUsers();
  const user=users.find(item=>item.id===req.params.id);
  if(!user)return res.status(404).json({error:'Usuário não encontrado.'});
  const before=publicUser(user);
  const requested=req.body?.roles??(req.body?.role!==undefined?[req.body.role]:userRoles(user));
  if(!Array.isArray(requested)||requested.some(role=>!['pending','member','editor','minister','student','admin'].includes(role)))return res.status(400).json({error:'Cargo inválido.'});
  const roles=userRoles({roles:requested}),role=primaryRole({roles});
  if(user.id===req.access.user?.id&&!roles.includes('admin'))return res.status(400).json({error:'Peça a outro administrador para remover seu cargo de administrador.'});
  const name=String(req.body?.name??user.name).trim().replace(/\s+/g,' ');
  const email=String(req.body?.email??user.email).trim().toLocaleLowerCase('pt-BR');
  const instruments=req.body?.instruments===undefined?user.instruments:[...new Set((Array.isArray(req.body.instruments)?req.body.instruments:[]).filter(item=>memberFunctions.has(item)))];
  if(name.split(' ').filter(Boolean).length<2)return res.status(400).json({error:'Informe nome e sobrenome.'});
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return res.status(400).json({error:'Informe um e-mail válido.'});
  if(users.some(item=>item.id!==user.id&&item.email===email))return res.status(409).json({error:'Este e-mail já está sendo usado.'});
  const lessonAccess=Boolean(req.body?.lessonAccess??user.lessonAccess)||roles.includes('student');
  if(!instruments.length&&!lessonAccess)return res.status(400).json({error:'Selecione ao menos uma função.'});
  const newPassword=String(req.body?.newPassword||'');
  if(newPassword){const policyError=passwordPolicyError(newPassword);if(policyError)return res.status(400).json({error:policyError});Object.assign(user,await passwordRecord(newPassword));}
  const studentInstrument=lessonAccess?String((req.body?.studentInstrument??user.studentInstrument) || '').trim().toLowerCase():'';
  if(lessonAccess&&!['violao','piano','bateria','baixo'].includes(studentInstrument))return res.status(400).json({error:'Escolha o instrumento para liberar a aba Aulas: violão, piano, bateria ou contrabaixo.'});
  Object.assign(user,{name,email,instruments,studentInstrument,lessonAccess,roles,role,roleUpdatedAt:new Date().toISOString()});
  await writeUsers(users);
  await addAudit(req.access,'update','user',user.id,user.name,before,publicUser(user));
  res.json(publicUser(user));
});

app.delete('/api/admin/users/:id',requireAdmin,async(req,res)=>{
  const users=await readUsers(),index=users.findIndex(item=>item.id===req.params.id);
  if(index<0)return res.status(404).json({error:'Usuário não encontrado.'});
  const user=users[index];
  if(user.id===req.access.user?.id)return res.status(400).json({error:'Você não pode excluir sua própria conta.'});
  const before=publicUser(user);users.splice(index,1);await writeUsers(users);
  await addAudit(req.access,'delete','user',user.id,user.name,before,null);
  res.status(204).end();
});
app.get('/api/admin/notifications/clear-all-temporary',requireAdmin,async(req,res)=>{
  const items=await readNotifications();
  await writeNotifications([]);
  res.json({cleared:items.length});
});
app.get('/api/notifications',requireMember,async(req,res)=>{
  const owner=actionOwner(req.access),items=await readNotifications();
  res.json(items.filter(item=>notificationVisible(item,req.access)).map(item=>({...item,read:Array.isArray(item.readBy)&&item.readBy.includes(owner)})));
});
app.post('/api/notifications/:id/read',requireMember,async(req,res)=>{
  const owner=actionOwner(req.access),items=await readNotifications(),item=items.find(entry=>entry.id===req.params.id);
  if(!item||!notificationVisible(item,req.access))return res.status(404).json({error:'Notificação não encontrada.'});
  item.readBy=[...new Set([...(Array.isArray(item.readBy)?item.readBy:[]),owner])];await writeNotifications(items);res.json({...item,read:true});
});

app.post('/api/requests',requireMember,async(req,res)=>{
  const message=String(req.body?.message||'').trim();
  const songId=String(req.body?.songId||'');
  const kind=String(req.body?.kind||'other');
  if(!['lyrics','chords','both','other'].includes(kind))return res.status(400).json({error:'Escolha um tipo de alteração válido.'});
  if(message.length<5)return res.status(400).json({error:'Explique o ajuste com pelo menos 5 caracteres.'});
  if(message.length>2000)return res.status(400).json({error:'A solicitação deve ter no máximo 2.000 caracteres.'});
  const song=(await readSongs()).find(item=>item.id===songId);
  if(!song)return res.status(404).json({error:'Música não encontrada.'});
  const now=new Date().toISOString();
  const item={id:randomUUID(),songId,songTitle:song.title,userId:req.access.user?.id || null,userName:req.access.user?.name || 'Administrador',userEmail:req.access.user?.email || '',kind,message,status:'open',createdAt:now,updatedAt:now};
  const items=await readRequests();items.unshift(item);await writeRequests(items);
  const admins=(await readUsers()).filter(user=>hasUserRole(user,'admin')).map(user=>user.id);
  await addNotification('request','Nova solicitação de ajuste',song.title,item.id,admins,'requests',item.id);
  res.status(201).json(item);
});
app.get('/api/admin/requests',requireAdmin,async(_req,res)=>res.json(await readRequests()));
app.patch('/api/admin/requests/:id',requireAdmin,async(req,res)=>{
  const status=String(req.body?.status||'');
  if(!['open','reviewing','done','rejected'].includes(status))return res.status(400).json({error:'Situação inválida.'});
  const items=await readRequests();
  const item=items.find(entry=>entry.id===req.params.id);
  if(!item)return res.status(404).json({error:'Solicitação não encontrada.'});
  const before={...item};
  if(item.kind==='editor-change'){
    if(['done','rejected'].includes(item.status))return res.status(409).json({error:'Esta solicitação já foi encerrada.'});
    if(status==='done'){
      const songs=await readSongs(),index=songs.findIndex(song=>song.id===item.songId),current=index<0?null:songs[index];
      const conflict=reviewConflict(item,current);if(conflict)return res.status(409).json({error:conflict});
      const approved=proposedSong(req.body?.song||item.proposedSong,current,item.songId,new Date().toISOString());
      if(!approved.title)return res.status(400).json({error:'Informe o título da música.'});
      if(songs.some(song=>song.id!==item.songId&&normalizedSongTitle(song.title)===normalizedSongTitle(approved.title)))return res.status(409).json({error:'Já existe uma música com este título.'});
      approved.version=(current?.version||0)+1;
      if(index<0)songs.unshift(approved);else songs[index]=approved;
      await writeSongs(songs);await addAudit(req.access,current?'update':'create','song',approved.id,approved.title,current,approved);
      item.appliedSong=approved;
    }
  }
  item.status=status;item.updatedAt=new Date().toISOString();item.resolvedBy=status==='done'||status==='rejected'?(req.access.user?.name||'Administrador'):'';await writeRequests(items);
  await addAudit(req.access,'update','request',item.id,`Solicitação: ${item.songTitle}`,before,item);
  res.json(item);
});

function actionData(value){return {practice:value?.practice&&typeof value.practice==='object'?value.practice:{},events:Array.isArray(value?.events)?value.events:[]};}
const serviceSlots=['teclado','violao','guitarra','baixo','bateria','apoio1','apoio2'];
function serviceAssignments(value){
  const source=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
  return Object.fromEntries(serviceSlots.map(slot=>[slot,String(source[slot]||'').trim()]).filter(([,userId])=>userId));
}
function serviceMessages(value){
  if(!Array.isArray(value))return [];
  return value.slice(-300).map(message=>({
    id:String(message?.id||randomUUID()),userId:String(message?.userId||''),userName:String(message?.userName||'Membro').slice(0,120),
    text:String(message?.text||'').trim().slice(0,1000),createdAt:String(message?.createdAt||new Date().toISOString()),
  })).filter(message=>message.text);
}
function serviceAttendance(value){
  const source=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
  return Object.fromEntries(Object.entries(source).map(([id,status])=>[String(id),String(status)]).filter(([,status])=>['confirmed','uncertain','absent'].includes(status)));
}
function serviceExpired(event){return Date.parse(event?.expiresAt)<=Date.now();}
function serviceClock(value){const text=String(value||'').trim();return /^([01]\d|2[0-3]):[0-5]\d$/.test(text)?text:'';}
function serviceRehearsal(value){const text=String(value||'').trim();return /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(text)?text:'';}
function serviceChatAllowed(event,access){
  if(accessHasRole(access,'admin'))return true;
  const userId=access?.user?.id;if(!userId)return false;
  if(event?.type==='meeting')return true;
  const assigned=Object.values(event?.assignments||{}).includes(userId);
  const attending=['confirmed','uncertain','absent'].includes(event?.attendance?.[userId]);
  return event?.ministerId===userId||assigned||attending;
}
function serviceSongKeys(value,songIds,fallback={}){
  const source=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
  return Object.fromEntries(songIds.map(songId=>{
    const key=String(source[songId]??fallback?.[songId]??'').trim();
    return [songId,/^[A-G](?:#|b)?$/.test(key)?key:''];
  }).filter(([,key])=>key));
}
const serviceSongCategoryValues=new Set(['pre_cult','cult','offering','backup']);
function serviceSongCategories(value,songIds,fallback={}){
  const source=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
  return Object.fromEntries(songIds.map(songId=>{
    const category=String(source[songId]??fallback?.[songId]??'cult');
    return [songId,serviceSongCategoryValues.has(category)?category:'cult'];
  }));
}
function cleanActionData(data){
  data.events=data.events.map(event=>({
    ...event,
    id:String(event.id||randomUUID()),
    type:['meeting','reunion','reuniao','reunião'].includes(String(event.type||'').toLowerCase())?'meeting':event.type==='rehearsal'?'rehearsal':'cult',
    description:String(event.description||'').slice(0,2000),
    location:String(event.location||'').trim().slice(0,240),
    songIds:Array.isArray(event.songIds)?event.songIds.map(String):[],
    songKeys:serviceSongKeys(event.songKeys,Array.isArray(event.songIds)?event.songIds.map(String):[]),
    songCategories:serviceSongCategories(event.songCategories,Array.isArray(event.songIds)?event.songIds.map(String):[]),
    ministerId:String(event.ministerId||''),
    assignments:serviceAssignments(event.assignments),
    messages:serviceMessages(event.messages),
    attendance:serviceAttendance(event.attendance),
    serviceTime:serviceClock(event.serviceTime)||'18:00',
    rehearsalAt:serviceRehearsal(event.rehearsalAt),
  }));
  return data;
}
function serviceEventForClient(event,users,access){
  const eligible=users.filter(user=>hasUserRole(user,'member','editor','minister','admin'));
  const person=userId=>{
    const user=eligible.find(item=>item.id===userId);
    return user?{id:user.id,name:user.name,photoUrl:user.photoUrl||'',instruments:Array.isArray(user.instruments)?user.instruments:[]}:null;
  };
  const {messages,...publicEvent}=event,canChat=serviceChatAllowed(event,access);
  return {
    ...publicEvent,
    archived:serviceExpired(event),
    minister:person(event.ministerId),
    team:Object.fromEntries(serviceSlots.map(slot=>[slot,person(event.assignments?.[slot])])),
    attendance:Object.fromEntries(Object.entries(event.attendance||{}).map(([userId,status])=>[userId,{status,user:person(userId)}])),
    chat:{canAccess:canChat,messages:canChat?messages.map(message=>{const sender=person(message.userId);return {...message,user:sender,userName:sender?.name||message.userName||'Membro'};}):[]},
    canManageSongs:access?.role==='admin'||Boolean(accessHasRole(access,'minister')&&access?.user?.id&&event.type==='cult'&&event.ministerId===access.user.id&&!serviceExpired(event)),
  };
}

/* Aulas: conteúdo didático, materiais, quizzes e progresso individual. */
function hasLessonAccess(user){return Boolean(user&&(hasUserRole(user,'student')||(user.lessonAccess&&['violao','piano','bateria','baixo'].includes(user.studentInstrument))));}
async function requireLessonAccess(req,res,next){
  const access=await accessForRequest(req);
  if(accessHasRole(access,'admin')){req.access=access;return next();}
  if(!hasLessonAccess(access.user))return res.status(403).json({error:'Este perfil não possui acesso às aulas.'});
  req.access=access;next();
}
async function readLessons(){return readCollection('lessons');}
async function writeLessons(lessons){await writeCollection('lessons',lessons);}
const lessonMaterialTypes=new Set(['text','pdf','image','video','table']);
const lessonMediaTypes=new Set(['image','video','youtube']);
function sanitizeLessonHtmlLegacy(value){
  let html=String(value||'').slice(0,120000).replace(/<(script|style|iframe|object|embed|form|svg)[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/<(script|style|iframe|object|embed|form|svg)[^>]*\/?>/gi,'').replace(/\son\w+=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,'').replace(/javascript\s*:/gi,'');
  const allowed=new Set(['p','div','br','strong','b','em','i','u','span','ul','ol','li','h2','h3','h4','blockquote','a','img','video','table','thead','tbody','tr','th','td']);
  html=html.replace(/<\/?([a-z0-9]+)([^>]*)>/gi,(full,tag,attrs)=>{const lower=String(tag).toLowerCase();if(!allowed.has(lower))return '';if(full.startsWith('</'))return `</${lower}>`;let safe='';String(attrs||'').replace(/([a-zA-Z:-]+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/g,(_,name,raw)=>{const key=name.toLowerCase(),value=String(raw).replace(/^['"]|['"]$/g,'');if(['class','title','alt','target','rel'].includes(key))safe+=` ${key}="${value.replace(/&/g,'&amp;').replace(/"/g,'&quot;')}"`;else if(key==='href'||key==='src'){if(/^(https?:\/\/|\/(?:media|lessons)\/)/i.test(value))safe+=` ${key}="${value.replace(/&/g,'&amp;').replace(/"/g,'&quot;')}"`;}else if(key==='style'){const styles=value.split(';').map(part=>part.trim()).filter(Boolean).filter(part=>/^(font-size|font-weight|font-style|text-decoration|color|background-color)\s*:/i.test(part)&&!/[<>]/.test(part)).join(';');if(styles)safe+=` style="${styles.replace(/"/g,'&quot;')}"`;}});return `<${lower}${safe}>`;});
  return html;
}
function sanitizeLessonHtml(value){
  let html=String(value||'').slice(0,120000).replace(/<(script|style|iframe|object|embed|form|svg)[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/<(script|style|iframe|object|embed|form|svg)[^>]*\/?>/gi,'').replace(/\son\w+=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,'').replace(/javascript\s*:/gi,'');
  const allowed=new Set(['p','div','br','strong','b','em','i','u','span','ul','ol','li','h2','h3','h4','blockquote','a','img','video','table','thead','tbody','tr','th','td']);
  html=html.replace(/<\/?([a-z0-9]+)([^>]*)>/gi,(full,tag,attrs)=>{const lower=String(tag).toLowerCase();if(!allowed.has(lower))return '';if(full.startsWith('</'))return `</${lower}>`;let safe='';String(attrs||'').replace(/([a-zA-Z:-]+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/g,(_,name,raw)=>{const key=name.toLowerCase(),attrValue=String(raw).replace(/^['"]|['"]$/g,'');if(['class','title','alt','target','rel'].includes(key))safe+=` ${key}="${attrValue.replace(/&/g,'&amp;').replace(/"/g,'&quot;')}"`;else if(key==='href'||key==='src'){if(/^(https?:\/\/|\/(?:media|lessons)\/)/i.test(attrValue))safe+=` ${key}="${attrValue.replace(/&/g,'&amp;').replace(/"/g,'&quot;')}"`;}else if(key==='style'){const styles=attrValue.split(';').map(part=>part.trim()).filter(Boolean).filter(part=>/^(font-size|font-weight|font-style|text-decoration|color|background-color|width|max-width|height)\s*:/i.test(part)&&!/[<>]/.test(part)).join(';');if(styles)safe+=` style="${styles.replace(/"/g,'&quot;')}"`;}});return `<${lower}${safe}>`;});
  return html;
}
function lessonMaterials(value){
  if(!Array.isArray(value))return [];
  return value.slice(0,40).map(item=>({
    id:String(item?.id||randomUUID()),type:lessonMaterialTypes.has(String(item?.type))?String(item.type):'text',
    title:String(item?.title||'Material').trim().slice(0,160),url:String(item?.url||'').trim().slice(0,2000),
    text:String(item?.text||'').trim().slice(0,10000),
    fontSize:Math.max(12,Math.min(36,Number(item?.fontSize)||18)),
    bold:Boolean(item?.bold),underline:Boolean(item?.underline),
    mediaType:lessonMediaTypes.has(String(item?.mediaType))?String(item.mediaType):'',
    mediaUrl:String(item?.mediaUrl||'').trim().slice(0,2000),
    rows:Array.isArray(item?.rows)?item.rows.slice(0,30).map(row=>Array.isArray(row)?row.slice(0,4).map(cell=>String(cell||'').trim().slice(0,120)):[]).filter(row=>row.length>=2):[]
  })).filter(item=>item.title&&(item.text||item.url||item.mediaUrl||item.rows.length));
}
function lessonQuiz(value){
  if(!Array.isArray(value))return [];
  return value.slice(0,30).map(item=>({
    id:String(item?.id||randomUUID()),question:String(item?.question||'').trim().slice(0,500),
    options:Array.isArray(item?.options)?item.options.map(option=>String(option).trim().slice(0,180)).filter(Boolean).slice(0,8):[],
    answer:Math.max(0,Math.min(7,Number(item?.answer)||0))
  })).filter(item=>item.question&&item.options.length>=2&&item.answer<item.options.length);
}
function normalizedLesson(value,index=0){
  const raw=value&&typeof value==='object'?value:{};
  return {
    id:String(raw.id||randomUUID()),order:Math.max(1,Number(raw.order)||index+1),title:String(raw.title||`Aula ${index+1}`).trim().slice(0,180),
    instrument:['violao','piano','bateria','baixo'].includes(String(raw.instrument||'').toLowerCase())?String(raw.instrument).toLowerCase():'violao',
    description:String(raw.description||'').trim().slice(0,4000),contentHtml:sanitizeLessonHtml(raw.contentHtml),exerciseHtml:sanitizeLessonHtml(raw.exerciseHtml),externalMedia:{type:lessonMediaTypes.has(String(raw.externalMedia?.type))?String(raw.externalMedia.type):'',title:String(raw.externalMedia?.title||'').trim().slice(0,160),url:String(raw.externalMedia?.url||'').trim().slice(0,2000)},requiresPractical:Boolean(raw.requiresPractical),
    materials:lessonMaterials(raw.materials),quiz:lessonQuiz(raw.quiz),createdAt:String(raw.createdAt||new Date().toISOString()),updatedAt:String(raw.updatedAt||new Date().toISOString())
  };
}
function lessonCompletion(user,lesson){
  const progress=user?.lessonProgress?.[lesson.id]||{};
  return {score:Number(progress.score)||0,quizPassed:Boolean(progress.quizPassed),practicalApproved:Boolean(progress.practicalApproved),completed:Boolean(progress.completed),answers:Array.isArray(progress.answers)?progress.answers:[],submittedAt:progress.submittedAt||''};
}
function lessonPassingScore(lesson){return lesson.order===1?85:90;}
function lessonReview(lesson,progress){
  if(!Array.isArray(progress.answers)||!progress.answers.length)return [];
  return lesson.quiz.map((item,index)=>({question:item.question,options:item.options,selected:Number.isInteger(progress.answers[index])?progress.answers[index]:null,correct:item.answer,isCorrect:Number(progress.answers[index])===item.answer}));
}
function lessonUnlocked(user,lessons,index){
  if(!hasLessonAccess(user))return false;
  if(index===0)return true;
  return lessonCompletion(user,lessons[index-1]).completed;
}
function lessonClient(lesson,user,index,all,includeAnswers=false){
  const progress=lessonCompletion(user,lesson),unlocked=lessonUnlocked(user,all,index);
  return {id:lesson.id,order:lesson.order,instrument:lesson.instrument,title:lesson.title,description:lesson.description,contentHtml:lesson.contentHtml,exerciseHtml:lesson.exerciseHtml,externalMedia:lesson.externalMedia,requiresPractical:lesson.requiresPractical,
    passingScore:lessonPassingScore(lesson),materials:lesson.materials,quiz:lesson.quiz.map(item=>includeAnswers?item:{id:item.id,question:item.question,options:item.options}),progress,review:lessonReview(lesson,progress),unlocked};
}
function lessonAdminProgress(lesson,users){
  return users.filter(user=>hasLessonAccess(user)&&(!lesson.instrument||user.studentInstrument===lesson.instrument)).map(user=>({user:publicUser(user),progress:lessonCompletion(user,lesson)}));
}
app.post('/api/admin/lessons/media',requireAdmin,lessonMediaUpload.single('media'),async(req,res)=>{
  if(!req.file&&req.body?.blobUrl){
    const uploaded=await registerUploadedBlob('lessons',req.body.blobUrl).catch(()=>null);
    if(!uploaded||!/^(image|video)\//.test(String(uploaded.contentType)))return res.status(415).json({error:'Use uma imagem ou vídeo compatível.'});
    return res.json({url:uploaded.path,name:basename(String(req.body.name||uploaded.path)),type:uploaded.contentType,size:uploaded.size});
  }
  const file=req.file;if(!file)return res.status(400).json({error:'Escolha uma imagem ou vídeo.'});
  const extension=extname(file.originalname).toLowerCase();const mime=String(file.mimetype||'');
  const allowed=new Set(['.jpg','.jpeg','.png','.webp','.gif','.mp4','.webm','.mov','.m4v']);
  if(!allowed.has(extension)&&!mime.startsWith('image/')&&!mime.startsWith('video/'))return res.status(415).json({error:'Use uma imagem ou vídeo compatível.'});
  const storedExtension=allowed.has(extension)?extension:(mime.startsWith('video/')?'.mp4':'.png');const url=await saveMedia('lessons',storedExtension,file.buffer,mime);
  res.json({url,name:basename(file.originalname),type:mime,size:file.size});
});
app.get('/api/lessons',requireLessonAccess,async(req,res)=>{
  let lessons=(await readLessons()).map((lesson,index)=>normalizedLesson(lesson,index)).sort((a,b)=>a.order-b.order||a.createdAt.localeCompare(b.createdAt));
  const users=await readUsers();
  if(accessHasRole(req.access,'admin'))return res.json(lessons.map((lesson,index)=>({...lesson,progressByStudent:lessonAdminProgress(lesson,users),unlocked:true})));
  const user=users.find(item=>item.id===req.access.user?.id);
  lessons=lessons.filter(lesson=>Number(lesson.order)===1||!lesson.instrument||lesson.instrument===user?.studentInstrument);
  res.json(lessons.map((lesson,index)=>lessonClient(lesson,user,index,lessons,false)));
});
app.post('/api/lessons/:id/quiz',requireLessonAccess,async(req,res)=>{
  if(accessHasRole(req.access,'admin'))return res.status(403).json({error:'Somente alunos podem responder aos quizzes.'});
  const lessons=(await readLessons()).map((lesson,index)=>normalizedLesson(lesson,index)).sort((a,b)=>a.order-b.order||a.createdAt.localeCompare(b.createdAt));
  const index=lessons.findIndex(lesson=>lesson.id===req.params.id);if(index<0)return res.status(404).json({error:'Aula não encontrada.'});
  const lesson=lessons[index],users=await readUsers(),user=users.find(item=>item.id===req.access.user?.id);
  if(lesson.instrument&&lesson.instrument!==user?.studentInstrument)return res.status(403).json({error:'Esta aula não corresponde ao instrumento deste perfil.'});
  if(!user)return res.status(404).json({error:'Aluno não encontrado.'});
  if(!lessonUnlocked(user,lessons,index))return res.status(403).json({error:'Conclua a aula anterior para desbloquear esta aula.'});
  const answers=Array.isArray(req.body?.answers)?req.body.answers:[],total=lesson.quiz.length;
  const correct=lesson.quiz.reduce((sum,item,position)=>sum+(Number(answers[position])===item.answer?1:0),0);
  const score=total?Math.round(correct/total*100):100,passingScore=lessonPassingScore(lesson),quizPassed=score>=passingScore,previous=lessonCompletion(user,lesson);
  user.lessonProgress=user.lessonProgress&&typeof user.lessonProgress==='object'?user.lessonProgress:{};
  user.lessonProgress[lesson.id]={score,quizPassed,answers:lesson.quiz.map((_,position)=>Number.isInteger(Number(answers[position]))?Number(answers[position]):null),practicalApproved:previous.practicalApproved,completed:quizPassed&&(!lesson.requiresPractical||previous.practicalApproved),submittedAt:new Date().toISOString()};
  await writeUsers(users);
  res.json({score,correct,total,passingScore,quizPassed,completed:user.lessonProgress[lesson.id].completed,review:lessonReview(lesson,lessonCompletion(user,lesson)),lesson:lessonClient(lesson,user,index,lessons,false)});
});
app.post('/api/admin/lessons',requireAdmin,async(req,res)=>{
  const lessons=(await readLessons()).map((lesson,index)=>normalizedLesson(lesson,index));
  const lesson=normalizedLesson({...req.body,id:randomUUID(),order:Number(req.body?.order)||lessons.length+1},lessons.length);
  if(!lesson.title)return res.status(400).json({error:'Informe o título da aula.'});
  lessons.push(lesson);await writeLessons(lessons);await addAudit(req.access,'create','lesson',lesson.id,lesson.title,null,lesson);res.status(201).json(lesson);
});
app.patch('/api/admin/lessons/:id',requireAdmin,async(req,res)=>{
  const lessons=(await readLessons()).map((lesson,index)=>normalizedLesson(lesson,index)),index=lessons.findIndex(lesson=>lesson.id===req.params.id);
  if(index<0)return res.status(404).json({error:'Aula não encontrada.'});
  const before=lessons[index],lesson=normalizedLesson({...before,...req.body,id:before.id},index);lessons[index]=lesson;await writeLessons(lessons);await addAudit(req.access,'update','lesson',lesson.id,lesson.title,before,lesson);res.json(lesson);
});
app.delete('/api/admin/lessons/:id',requireAdmin,async(req,res)=>{
  const lessons=(await readLessons()).map((lesson,index)=>normalizedLesson(lesson,index)),lesson=lessons.find(item=>item.id===req.params.id);if(!lesson)return res.status(404).json({error:'Aula não encontrada.'});
  await writeLessons(lessons.filter(item=>item.id!==lesson.id));await addAudit(req.access,'delete','lesson',lesson.id,lesson.title,lesson,null);res.status(204).end();
});
app.post('/api/admin/lessons/:id/approve/:userId',requireAdmin,async(req,res)=>{
  const lessons=(await readLessons()).map((lesson,index)=>normalizedLesson(lesson,index)),lesson=lessons.find(item=>item.id===req.params.id),users=await readUsers(),user=users.find(item=>item.id===req.params.userId);
  if(!lesson||!user||!hasLessonAccess(user))return res.status(404).json({error:'Aula ou aluno não encontrado.'});
  user.lessonProgress=user.lessonProgress&&typeof user.lessonProgress==='object'?user.lessonProgress:{};const progress=lessonCompletion(user,lesson);
  if(!progress.quizPassed)return res.status(400).json({error:'O aluno precisa atingir 90% no quiz antes da liberação prática.'});
  user.lessonProgress[lesson.id]={...progress,practicalApproved:true,completed:true,approvedAt:new Date().toISOString()};await writeUsers(users);res.json({ok:true,progress:user.lessonProgress[lesson.id]});
});
app.get('/api/practice',requireMember,async(req,res)=>{
  const data=cleanActionData(actionData(await readActions())),owner=actionOwner(req.access);
  await writeActions(data);res.json(data.practice[owner] || []);
});
app.post('/api/practice/:songId',requireMember,async(req,res)=>{
  const song=(await readSongs()).find(item=>item.id===req.params.songId);
  if(!song)return res.status(404).json({error:'Música não encontrada.'});
  const data=cleanActionData(actionData(await readActions())),owner=actionOwner(req.access),list=data.practice[owner] ||= [];
  if(!list.some(item=>item.songId===song.id))list.push({songId:song.id,addedAt:new Date().toISOString()});
  await writeActions(data);res.status(201).json(list);
});
app.delete('/api/practice/:songId',requireMember,async(req,res)=>{
  const data=cleanActionData(actionData(await readActions())),owner=actionOwner(req.access);
  data.practice[owner]=(data.practice[owner]||[]).filter(item=>item.songId!==req.params.songId);
  await writeActions(data);res.status(204).end();
});
app.put('/api/practice/order',requireMember,async(req,res)=>{
  const ids=Array.isArray(req.body?.songIds)?req.body.songIds.map(String):[],data=cleanActionData(actionData(await readActions())),owner=actionOwner(req.access),list=data.practice[owner]||[];
  if(ids.length!==list.length||new Set(ids).size!==list.length||ids.some(id=>!list.some(item=>item.songId===id)))return res.status(400).json({error:'A ordem enviada não corresponde à lista atual.'});
  const byId=new Map(list.map(item=>[item.songId,item]));data.practice[owner]=ids.map(id=>byId.get(id));await writeActions(data);res.json(data.practice[owner]);
});
app.get('/api/services',requireMember,async(req,res)=>{
  const data=cleanActionData(actionData(await readActions()));await writeActions(data);
  const users=await readUsers();
  const visible=accessHasRole(req.access,'admin')?data.events:data.events.filter(event=>!serviceExpired(event));
  res.json(visible.sort((a,b)=>a.date.localeCompare(b.date)).map(event=>serviceEventForClient(event,users,req.access)));
});
app.post('/api/services',requireAdmin,async(req,res)=>{
  const type=['cult','rehearsal','meeting'].includes(req.body?.type)?req.body.type:'cult';
  const date=String(req.body?.date||''),location=String(req.body?.location||'').trim().slice(0,240),expiresAt=eventExpiry(date),songIds=[...new Set(Array.isArray(req.body?.songIds)?req.body.songIds.map(String):[])];
  if(!expiresAt||Date.parse(expiresAt)<=Date.now())return res.status(400).json({error:'Escolha uma data que ainda não terminou.'});
  if(type==='meeting'&&!location)return res.status(400).json({error:'Informe o local da reunião.'});
  const validIds=new Set((await readSongs()).map(song=>song.id));
  if(songIds.some(id=>!validIds.has(id)))return res.status(400).json({error:'A lista contém uma música inválida.'});
  const users=await readUsers(),eligibleIds=new Set(users.filter(user=>hasUserRole(user,'member','editor','minister','admin')).map(user=>user.id));
  const ministerId=type==='cult'?String(req.body?.ministerId||''):'';
  if(ministerId&&!eligibleIds.has(ministerId))return res.status(400).json({error:'Escolha um ministro válido.'});
  const data=cleanActionData(actionData(await readActions()));
  const songKeys=serviceSongKeys(req.body?.songKeys,songIds),songCategories=serviceSongCategories(req.body?.songCategories,songIds);
  if(songIds.some(id=>!songKeys[id]))return res.status(400).json({error:'Defina o tom de cada música do culto.'});
  const serviceTime=serviceClock(req.body?.serviceTime)||(type==='rehearsal'?'19:30':'18:00'),rehearsalAt=type==='cult'?(serviceRehearsal(req.body?.rehearsalAt)||`${date}T16:30`):'';
  const event={id:randomUUID(),type,description:String(req.body?.description||'').trim().slice(0,2000),location,date,serviceTime,rehearsalAt,ministerId,songIds,songKeys,songCategories,assignments:{},attendance:{},messages:[],expiresAt,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
  data.events.push(event);
  try{await writeActions(data);}catch(error){console.error('service create failed',error);return res.status(500).json({error:'Não foi possível salvar o evento no banco de dados.'});}
  try{await addNotification(type,type==='cult'?'Novo culto programado':type==='meeting'?'Nova reunião programada':'Novo ensaio programado',`${date} às ${serviceTime}`,event.id,null,'services',event.id);}catch(error){console.error('service notification failed',error);}
  try{await addAudit(req.access,'create','event',event.id,type==='cult'?'Culto':type==='meeting'?'Reunião':'Ensaio',null,event);}catch(error){console.error('service audit failed',error);}
  res.status(201).json(serviceEventForClient(event,users,req.access));
});
app.patch('/api/services/:id',requireMember,async(req,res)=>{
  const requestedId=String(req.params.id||'');
  const data=cleanActionData(actionData(await readActions())),event=data.events.find(item=>String(item.id)===requestedId);
  if(!event)return res.status(404).json({error:'Culto não encontrado.'});
  const access=req.access,limitedMinister=!accessHasRole(access,'admin');
  if(limitedMinister&&!(accessHasRole(access,'minister')&&access.user?.id===event.ministerId&&event.type==='cult'&&!serviceExpired(event)))return res.status(403).json({error:'Você só pode organizar as músicas do culto em que está escalado como ministro de louvor.'});
  const before=structuredClone(event),type=['cult','rehearsal','meeting'].includes(req.body?.type)?req.body.type:event.type||'cult';
  const date=limitedMinister?event.date:String(req.body?.date||event.date),location=limitedMinister?event.location:String(req.body?.location??event.location??'').trim().slice(0,240),expiresAt=eventExpiry(date),songIds=[...new Set(Array.isArray(req.body?.songIds)?req.body.songIds.map(String):event.songIds)];
  const validIds=new Set((await readSongs()).map(song=>song.id));
  if(!expiresAt||Date.parse(expiresAt)<=Date.now()||songIds.some(id=>!validIds.has(id))||(type==='meeting'&&!location))return res.status(400).json({error:'Informe uma data, local e músicas válidos.'});
  const users=await readUsers(),eligibleIds=new Set(users.filter(user=>hasUserRole(user,'member','editor','minister','admin')).map(user=>user.id));
  const ministerId=limitedMinister?event.ministerId:(type==='cult'?(req.body?.ministerId===undefined?event.ministerId:String(req.body.ministerId||'')):'');
  if(ministerId&&!eligibleIds.has(ministerId))return res.status(400).json({error:'Escolha um ministro válido.'});
  const songKeys=serviceSongKeys(req.body?.songKeys,songIds,event.songKeys),songCategories=serviceSongCategories(req.body?.songCategories,songIds,event.songCategories);
  if(songIds.some(id=>!songKeys[id]))return res.status(400).json({error:'Defina o tom de cada música do culto.'});
  const serviceTime=limitedMinister?event.serviceTime:(req.body?.serviceTime===undefined?(serviceClock(event.serviceTime)||(type==='rehearsal'?'19:30':'18:00')):(serviceClock(req.body.serviceTime)||(type==='rehearsal'?'19:30':'18:00'))),rehearsalAt=limitedMinister?event.rehearsalAt:(type==='cult'?(req.body?.rehearsalAt===undefined?(event.rehearsalAt||`${date}T16:30`):(serviceRehearsal(req.body.rehearsalAt)||`${date}T16:30`)):'');
  Object.assign(event,{type:limitedMinister?event.type:type,description:limitedMinister?event.description:String(req.body?.description??event.description??'').trim().slice(0,2000),location,date,serviceTime,rehearsalAt,ministerId,songIds,songKeys,songCategories,expiresAt,updatedAt:new Date().toISOString()});await writeActions(data);
  await addAudit(req.access,'update','event',event.id,type==='cult'?'Culto':type==='meeting'?'Reunião':'Ensaio',before,event);
  try{await addNotification('event-update',`${type==='cult'?'Culto':type==='meeting'?'Reunião':'Ensaio'} atualizado`,`${date} às ${serviceTime}`,event.id,null,'services',event.id);}catch(error){console.error('service update notification failed',error);}
  res.json(serviceEventForClient(event,users,req.access));
});
app.patch('/api/services/:id/assignment',requireMember,async(req,res)=>{
  if(!req.access.user)return res.status(400).json({error:'Entre com sua conta pessoal para participar da escala.'});
  const slot=String(req.body?.slot||'');
  if(!serviceSlots.includes(slot))return res.status(400).json({error:'Escolha uma função válida.'});
  const requestedId=decodeURIComponent(String(req.params.id||'')).trim();
  const data=cleanActionData(actionData(await readActions()));
  const event=data.events.find(item=>[item.id,item.eventId,item.entityId,item.serviceId].some(value=>String(value||'').trim()===requestedId));
  if(!event)return res.status(404).json({error:'Culto não encontrado.'});
  if(serviceExpired(event))return res.status(409).json({error:'Este culto já foi encerrado e está disponível somente no histórico.'});
  const userId=req.access.user.id,current=event.assignments?.[slot]||'';
  if(current&&current!==userId)return res.status(409).json({error:'Esta função já foi assumida por outro membro.'});
  event.assignments=serviceAssignments(event.assignments);
  for(const key of serviceSlots)if(event.assignments[key]===userId)delete event.assignments[key];
  if(current!==userId){
    event.assignments[slot]=userId;
    event.attendance=serviceAttendance(event.attendance);
    if(event.attendance[userId]==='absent')delete event.attendance[userId];
  }
  event.updatedAt=new Date().toISOString();
  await writeActions(data);
  res.json(serviceEventForClient(event,await readUsers(),req.access));
});
app.patch('/api/services/:id/attendance',requireMember,async(req,res)=>{
  if(!req.access.user)return res.status(400).json({error:'Entre com sua conta pessoal para informar sua presença.'});
  const status=String(req.body?.status||'');
  if(!['confirmed','uncertain','absent'].includes(status))return res.status(400).json({error:'Escolha uma situação válida.'});
  const data=cleanActionData(actionData(await readActions())),event=data.events.find(item=>item.id===req.params.id);
  if(!event)return res.status(404).json({error:'Evento não encontrado.'});
  if(serviceExpired(event))return res.status(409).json({error:'Este evento já foi encerrado.'});
  event.attendance=serviceAttendance(event.attendance);
  if(event.attendance[req.access.user.id]===status)delete event.attendance[req.access.user.id];
  else{
    event.attendance[req.access.user.id]=status;
    if(status==='absent'){
      event.assignments=serviceAssignments(event.assignments);
      for(const key of serviceSlots)if(event.assignments[key]===req.access.user.id)delete event.assignments[key];
    }
  }
  event.updatedAt=new Date().toISOString();
  await writeActions(data);res.json(serviceEventForClient(event,await readUsers(),req.access));
});
async function handleServiceMessage(req,res,expectedType=''){
  const text=String(req.body?.text||'').trim();
  if(!text)return res.status(400).json({error:'Digite uma mensagem.'});
  if(text.length>1000)return res.status(400).json({error:'A mensagem deve ter no máximo 1.000 caracteres.'});
  const requestedId=decodeURIComponent(String(req.params.id||'')).trim();
  const data=cleanActionData(actionData(await readActions()));
  const event=data.events.find(item=>String(item.id||'').trim()===requestedId);
  if(!event||expectedType&&event.type!==expectedType)return res.status(404).json({error:expectedType==='meeting'?'Reunião não encontrada.':'Culto não encontrado.'});
  if(serviceExpired(event))return res.status(409).json({error:expectedType==='meeting'?'O chat desta reunião foi encerrado e está somente para consulta.':'O chat deste culto foi encerrado e está somente para consulta.'});
  if(!serviceChatAllowed(event,req.access))return res.status(403).json({error:'Você não tem permissão para acessar o chat deste evento.'});
  const message={id:randomUUID(),userId:req.access.user?.id||'legacy-admin',userName:req.access.user?.name||'Administração',text,createdAt:new Date().toISOString()};
  event.messages=serviceMessages([...(event.messages||[]),message]);event.updatedAt=message.createdAt;
  await writeActions(data);
  res.status(201).json(serviceEventForClient(event,await readUsers(),req.access));
}
app.post('/api/services/:id/messages',requireMember,(req,res)=>handleServiceMessage(req,res));
app.post('/api/meetings/:id/messages',requireMember,(req,res)=>handleServiceMessage(req,res,'meeting'));
app.delete('/api/services/:id',requireAdmin,async(req,res)=>{
  const data=cleanActionData(actionData(await readActions())),before=data.events.find(item=>item.id===req.params.id);data.events=data.events.filter(item=>item.id!==req.params.id);await writeActions(data);if(before)await addAudit(req.access,'delete','event',before.id,before.type==='rehearsal'?'Ensaio':'Culto',before,null);res.status(204).end();
});

app.get('/api/songs', requireMember, async (_req, res) => res.json(await readSongs()));
app.get('/api/chords', requireMember, async (_req, res) => res.json(await readChords()));
app.put('/api/chords', requireAdmin, async (req, res) => {
  const chords = req.body && typeof req.body === 'object' ? req.body : {};
  const before=await readChords();
  await writeChords(chords);
  await addAudit(req.access,'update','chords','catalog','Dicionário de acordes',before,chords);
  res.json(chords);
});

app.post('/api/import', requireSongEditor, upload.array('files', 12), async (req, res) => {
  const results = [];
  for (const file of req.files || []) {
    try { results.push({ name: file.originalname, ...(await extract(file)) }); }
    catch (error) {
      results.push({ name: file.originalname, error: `Não foi possível ler este arquivo: ${error.message}` });
    }
  }
  res.json({ results });
});

// Importação na Vercel: o navegador envia os arquivos ao Blob e manda só os endereços.
app.post('/api/import/blobs', requireSongEditor, async (req, res) => {
  const files = Array.isArray(req.body?.files) ? req.body.files.slice(0, 12) : [];
  const results = [];
  for (const item of files) {
    const name = String(item?.name || 'arquivo');
    try {
      const buffer = await fetchBlobBuffer(item?.url);
      results.push({ name, ...(await extract({ originalname: name, buffer })) });
    } catch (error) {
      results.push({ name, error: `Não foi possível ler este arquivo: ${error.message}` });
    } finally {
      if (item?.url) await deleteBlob(item.url);
    }
  }
  res.json({ results });
});

app.post('/api/import/url', requireSongEditor, async (req, res) => {
  try {
    res.json(await readCifraClub(req.body?.url));
  } catch (error) {
    await logImportError({at:new Date().toISOString(),url:String(req.body?.url || ''),error:error.message});
    res.status(422).json({error:error.message});
  }
});

async function submitSongProposal(req,res,beforeSong,song){
  if(!song.title)return res.status(400).json({error:'Informe o título da música.'});
  const items=await readRequests();
  const fingerprint=createHash('sha256').update(JSON.stringify([req.access.user?.id,song.id,beforeSong?.version,song.title,song.text,song.chords,song.parts,song.bold,song.originalKey,song.bpm,song.notes,song.youtubeUrl,song.needsReview])).digest('hex');
  let item=items.find(entry=>entry.fingerprint===fingerprint&&['open','reviewing'].includes(entry.status));
  if(!item){
    const now=new Date().toISOString();
    item={id:randomUUID(),fingerprint,kind:'editor-change',songId:song.id,songTitle:song.title,userId:req.access.user?.id,userName:req.access.user?.name||'Editor',userEmail:req.access.user?.email||'',message:'Edição enviada para revisão administrativa.',status:'open',createdAt:now,updatedAt:now,beforeSong,proposedSong:song};
    items.unshift(item);await writeRequests(items);
    const admins=(await readUsers()).filter(user=>hasUserRole(user,'admin')).map(user=>user.id);
    await addNotification('request','Edição aguardando revisão',song.title,item.id,admins,'requests',item.id);
  }
  res.status(202).json({pendingReview:true,requestId:item.id,current:beforeSong});
}

app.post('/api/songs', requireSongEditor, async (req, res) => {
  const song = req.body || {};
  if (!String(song.title || '').trim()) return res.status(400).json({ error: 'Informe o título da música.' });
  const songs = await readSongs();
  const sameId = song.id && songs.find((item) => item.id === song.id);
  if (sameId) return res.status(200).json(sameId);
  const now = new Date().toISOString();
  const created = {
    id: song.id || randomUUID(), title: String(song.title).trim().toLocaleUpperCase('pt-BR'), text: String(song.text || '').replace(/\r\n?/g, '\n'),
    parts: Array.isArray(song.parts) ? song.parts : [],
    bold: Array.isArray(song.bold) ? song.bold : [],
    chords: Array.isArray(song.chords) ? song.chords : [], originalKey: song.originalKey || 'C',
    needsReview: Boolean(song.needsReview), bpm: Math.max(0,Math.min(300,Number(song.bpm)||0)),
    notes:String(song.notes||'').trim().slice(0,10000),
    youtubeUrl:normalizeYouTubeUrl(song.youtubeUrl),
    sourceTone: String(song.sourceTone || ''), sourceName: song.sourceName || '', sourceType: song.sourceType || '', relativePath: song.relativePath || '',
    createdAt: now, updatedAt: now, version: 1,
  };
  if(!accessHasRole(req.access,'admin'))return submitSongProposal(req,res,null,proposedSong(created,null,created.id,now));
  const deduped=dedupeSongs([created,...songs]);
  await writeSongs(deduped.songs);
  const kept=deduped.songs.find(item=>item.id===created.id);
  if(!kept){
    const existing=deduped.songs.find(item=>normalizedSongTitle(item.title)===normalizedSongTitle(created.title)) || deduped.songs[0];
    return res.status(200).json({...existing,duplicateIgnored:true});
  }
  await addAudit(req.access,'create','song',kept.id,kept.title,null,kept);
  res.status(201).json(kept);
});

app.put('/api/songs/:id', requireSongEditor, async (req, res) => {
  const songs = await readSongs();
  const index = songs.findIndex((song) => song.id === req.params.id);
  if (index < 0) return res.status(404).json({ error: 'Música não encontrada.' });
  const current = songs[index];
  if (Number(req.body?.expectedVersion) !== current.version) {
    return res.status(409).json({ error: 'Esta música foi alterada em outro lugar.', current });
  }
  const update = req.body?.song || {};
  if(!accessHasRole(req.access,'admin'))return submitSongProposal(req,res,current,proposedSong(update,current,current.id,new Date().toISOString()));
  songs[index] = {
    ...current, title: String(update.title || current.title).trim().toLocaleUpperCase('pt-BR'), text: String(update.text ?? current.text).replace(/\r\n?/g, '\n'),
    parts: Array.isArray(update.parts) ? update.parts : current.parts || [],
    bold: Array.isArray(update.bold) ? update.bold : current.bold || [],
    chords: Array.isArray(update.chords) ? update.chords : current.chords,
    originalKey: update.originalKey || current.originalKey,
    needsReview: typeof update.needsReview === 'boolean' ? update.needsReview : Boolean(current.needsReview),
    bpm: Math.max(0,Math.min(300,Number(update.bpm ?? current.bpm)||0)),
    notes:String(update.notes??current.notes??'').trim().slice(0,10000),
    youtubeUrl:normalizeYouTubeUrl(update.youtubeUrl??current.youtubeUrl),
    updatedAt: new Date().toISOString(), version: current.version + 1,
  };
  await writeSongs(songs);
  await addAudit(req.access,'update','song',current.id,songs[index].title,current,songs[index]);
  res.json(songs[index]);
});

app.delete('/api/songs/:id', requireAdmin, async (req, res) => {
  const songs = await readSongs();
  const current = songs.find((song) => song.id === req.params.id);
  if (!current) return res.status(404).json({ error: 'Música não encontrada.' });
  const expectedVersion = Number(req.query.expectedVersion);
  if (expectedVersion && expectedVersion !== current.version) {
    return res.status(409).json({ error: 'Esta música foi alterada em outro lugar.', current });
  }
  const next = songs.filter((song) => song.id !== req.params.id);
  await writeSongs(next);
  await addAudit(req.access,'delete','song',current.id,current.title,current,null);
  res.status(204).end();
});

app.get('/api/admin/audit',requireAdmin,async(_req,res)=>res.json(await readAudit()));
app.post('/api/admin/audit/:id/revert',requireAdmin,async(req,res)=>{
  const items=await readAudit(),entry=items.find(item=>item.id===req.params.id);
  if(!entry)return res.status(404).json({error:'Registro do histórico não encontrado.'});
  if(entry.entityType==='song'){
    const songs=await readSongs(),index=songs.findIndex(song=>song.id===entry.entityId),before=entry.before;
    if(before){if(index>=0)songs[index]={...before,updatedAt:new Date().toISOString(),version:(songs[index]?.version||before.version||0)+1};else songs.push({...before,updatedAt:new Date().toISOString(),version:(before.version||0)+1});}
    else if(index>=0)songs.splice(index,1);
    await writeSongs(songs);
  }else if(entry.entityType==='event'){
    const data=cleanActionData(actionData(await readActions())),index=data.events.findIndex(event=>event.id===entry.entityId);
    if(entry.before){if(index>=0)data.events[index]=entry.before;else data.events.push(entry.before);}else if(index>=0)data.events.splice(index,1);
    await writeActions(data);
  }else if(entry.entityType==='chords')await writeChords(entry.before||{});
  else if(entry.entityType==='lesson'){
    const lessons=(await readLessons()).map((lesson,index)=>normalizedLesson(lesson,index)),index=lessons.findIndex(lesson=>lesson.id===entry.entityId);
    if(entry.before){if(index>=0)lessons[index]=entry.before;else lessons.push(entry.before);}else if(index>=0)lessons.splice(index,1);
    await writeLessons(lessons);
  }
  else return res.status(400).json({error:'Este tipo de alteração ainda não pode ser revertido automaticamente.'});
  await addAudit(req.access,'revert',entry.entityType,entry.entityId,`Reversão: ${entry.label}`,entry.after,entry.before);
  res.json({ok:true});
});

app.post('/api/songs/:id/audio', requireAdmin, audioUpload.single('audio'), async (req, res) => {
  if (!req.file && req.body?.blobUrl) {
    const songs = await readSongs();
    const index = songs.findIndex(song => song.id === req.params.id);
    if (index < 0) return res.status(404).json({ error: 'Música não encontrada.' });
    const uploaded = await registerUploadedBlob('audio', req.body.blobUrl).catch(() => null);
    if (!uploaded || !/^(audio|video\/webm)/.test(String(uploaded.contentType))) return res.status(415).json({ error: 'Use um arquivo MP3, WAV, M4A, AAC, OGG ou WebM.' });
    const previous = songs[index].audio?.url;
    songs[index] = { ...songs[index], audio: { fileName: basename(uploaded.path), url: uploaded.path, name: basename(String(req.body.name || 'audio')), type: uploaded.contentType, size: uploaded.size }, updatedAt: new Date().toISOString(), version: (songs[index].version || 0) + 1 };
    await writeSongs(songs);
    if (previous && previous !== uploaded.path) await deleteMedia(previous);
    return res.json(songs[index]);
  }
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'Escolha um arquivo de áudio.' });
  const extension = extname(file.originalname).toLowerCase();
  const allowed = new Set(['.mp3','.wav','.m4a','.aac','.ogg','.oga','.webm']);
  if (!allowed.has(extension) && !String(file.mimetype || '').startsWith('audio/')) {
    return res.status(415).json({ error: 'Use um arquivo MP3, WAV, M4A, AAC, OGG ou WebM.' });
  }
  const songs = await readSongs();
  const index = songs.findIndex(song => song.id === req.params.id);
  if (index < 0) return res.status(404).json({ error: 'Música não encontrada.' });
  const storedExtension = allowed.has(extension) ? extension : '.audio';
  const url = await saveMedia('audio', storedExtension, file.buffer, file.mimetype);
  const fileName = basename(url);
  const previousFile = songs[index].audio?.url;
  songs[index] = {
    ...songs[index],
    audio: { fileName, url, name:basename(file.originalname), type:file.mimetype, size:file.size },
    updatedAt:new Date().toISOString(), version:(songs[index].version || 0) + 1,
  };
  await writeSongs(songs);
  if (previousFile && previousFile !== url) await deleteMedia(previousFile);
  res.json(songs[index]);
});

// Backup semanal: chamado pela Vercel Cron com "Authorization: Bearer CRON_SECRET".
app.get('/api/cron/backup',async(req,res,next)=>{
  try{
    const expected=`Bearer ${process.env.CRON_SECRET||''}`;
    const given=String(req.headers.authorization||'');
    if(!process.env.CRON_SECRET||given.length!==expected.length||!timingSafeEqual(Buffer.from(given),Buffer.from(expected)))return res.status(401).json({error:'Não autorizado.'});
    const {runBackup}=await import('./backup.mjs');
    const result=await runBackup();
    console.log('backup ok',JSON.stringify(result));
    res.json({ok:true,...result});
  }catch(error){console.error('backup falhou',error);next(error);}
});

// Importação única dos dados antigos. Só funciona enquanto a variável
// MIGRATION_TOKEN existir; depois da migração ela é removida da Vercel.
app.post('/api/admin/migrate',async(req,res,next)=>{
  try{
    const expected=String(process.env.MIGRATION_TOKEN||'');
    const given=String(req.headers['x-migration-token']||'');
    if(expected.length<32||given.length!==expected.length||!timingSafeEqual(Buffer.from(given),Buffer.from(expected)))return res.status(404).json({error:'Rota indisponível.'});
    const {importDataset,importMediaFile}=await import('./migrate.mjs');
    if(req.body?.media)return res.json(await importMediaFile(req.body.media));
    res.json(await importDataset(req.body?.dataset||{}));
  }catch(error){next(error);}
});

// Envio direto do navegador para o Vercel Blob (arquivos acima de 4,5 MB).
const directUploadRules={
  audio:{check:requireRoles(['admin']),types:['audio/*','video/webm'],max:100*1024*1024},
  import:{check:requireRoles(['editor','admin']),types:['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.presentationml.presentation','application/vnd.ms-powerpoint','application/msword','application/octet-stream'],max:80*1024*1024},
  lessons:{check:requireRoles(['admin']),types:['image/*','video/*'],max:80*1024*1024},
  profiles:{check:requireRoles(['member','editor','minister','student','admin']),types:['image/jpeg','image/png','image/webp'],max:5*1024*1024},
};
function requireRoles(roles){return access=>accessHasRole(access,...roles);}
app.post('/api/blob/upload',async(req,res,next)=>{
  try{
    if(storageMode!=='blob')return res.status(400).json({error:'Envio direto indisponível neste servidor.'});
    const access=await accessForRequest(req);
    const result=await handleUpload({
      body:req.body,request:req,
      onBeforeGenerateToken:async(pathname,clientPayload)=>{
        let kind='';try{kind=String(JSON.parse(clientPayload||'{}').kind||'');}catch{}
        const rule=directUploadRules[kind];
        if(!rule||!rule.check(access))throw new Error('Você não tem permissão para enviar este arquivo.');
        const prefix=kind==='import'?'import/':`media/${kind}/`;
        if(!String(pathname).startsWith(prefix)||String(pathname).includes('..'))throw new Error('Destino de envio inválido.');
        return {allowedContentTypes:rule.types,maximumSizeInBytes:rule.max,addRandomSuffix:true,tokenPayload:JSON.stringify({kind,userId:access.user?.id||'admin'})};
      },
      onUploadCompleted:async()=>{},
    });
    res.json(result);
  }catch(error){res.status(400).json({error:error.message||'Não foi possível preparar o envio.'});}
});

installBrandingRoutes(app,requireAdmin);
app.get('/media/:kind/:file', requireMember, (req,res,next)=>serveMedia(req,res).catch(next));
app.use((error,req,res,next)=>{
  if(!req.path.startsWith('/api/')&&!req.path.startsWith('/media/'))return next(error);
  if(error?.code==='LIMIT_FILE_SIZE')return res.status(413).json({error:'O arquivo é maior que o limite permitido.'});
  if(error?.code==='LIMIT_UNEXPECTED_FILE')return res.status(400).json({error:'Envie somente um arquivo por vez.'});
  console.error(error);
  res.status(500).json({error:'Não foi possível concluir esta ação. Tente novamente.'});
});
app.use('/api',(_req,res)=>res.status(404).json({error:'Esta função ainda não está disponível no servidor. Atualize o aplicativo e tente novamente.'}));

// Uso local (npm start): o próprio servidor entrega o site compilado.
// Na Vercel, o site é servido pela CDN e este arquivo só responde /api e /media.
const distDir = join(root, 'dist');
app.get('/sw.js', (_req, res) => { res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate'); res.sendFile(join(root, 'public', 'sw.js')); });
app.get('/', (_req, res) => { res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate'); res.sendFile(join(distDir, 'index.html')); });
app.use(express.static(distDir));
app.get('*path', (_req, res) => res.sendFile(join(distDir, 'index.html'), (error) => {
  if (error) res.status(404).send('O app ainda não foi compilado. Rode npm run build.');
}));

export default app;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  app.listen(port, process.env.HOST || '0.0.0.0', () => {
    console.log(`Cifras da Igreja disponível na porta ${port}`);
  });
}
