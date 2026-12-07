import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDir = path.join(projectRoot, 'exports');
const instrumentMode = process.argv.includes('--guitar') ? 'guitar' : 'piano';
const outputFile = path.join(outputDir, instrumentMode === 'guitar' ? 'Audios-Acordes-Violao-Aco-House-Tangedores.zip' : 'Audios-Acordes-Piano-House-Tangedores.zip');
const chromeCandidates = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];
const chromePath = (await Promise.all(chromeCandidates.map(async candidate => ({ candidate, exists: await fs.access(candidate).then(() => true).catch(() => false) })))).find(item => item.exists)?.candidate;
if (!chromePath) throw new Error('Chrome ou Edge não foi encontrado para renderizar os áudios.');

const html = String.raw`<!doctype html><meta charset="utf-8"><title>Gerando acordes</title><body><pre id="status">Preparando...</pre><script>
const instrumentMode=${JSON.stringify(instrumentMode)};
const sampleNames=['C4','Cs4','D4','Ds4','E4','F4','Fs4','G4','Gs4','A4','As4','B4'];
const guitarSamples=[
  {midi:40,file:'INSGuitarSteel_StringLowE_Vel02_E2_01.ogg'},
  {midi:45,file:'INSGuitarSteel_StringA_Vel02_A2_01.ogg'},
  {midi:50,file:'INSGuitarSteel_StringD_Vel02_D3_01.ogg'},
  {midi:55,file:'INSGuitarSteel_StringG_Vel02_G3_01.ogg'},
  {midi:59,file:'INSGuitarSteel_StringB_Vel02_B3_01.ogg'},
  {midi:64,file:'INSGuitarSteel_StringHighE_Vel02_E4_01.ogg'},
];
const status=document.querySelector('#status');
const encoder=new TextEncoder();
const concat=parts=>{const size=parts.reduce((total,part)=>total+part.length,0),result=new Uint8Array(size);let offset=0;for(const part of parts){result.set(part,offset);offset+=part.length;}return result;};
const little=(value,size)=>{const bytes=new Uint8Array(size),view=new DataView(bytes.buffer);if(size===2)view.setUint16(0,value,true);else view.setUint32(0,value>>>0,true);return bytes;};
const crcTable=(()=>{const table=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;table[n]=c>>>0;}return table;})();
const crc32=bytes=>{let crc=0xffffffff;for(const byte of bytes)crc=crcTable[(crc^byte)&255]^(crc>>>8);return(crc^0xffffffff)>>>0;};
const safeName=symbol=>symbol.replaceAll('#','s').replaceAll('/','_sobre_').replace(/[^A-Za-z0-9_+-]/g,'_');

function wavBytes(buffer){
  const channels=2,sampleRate=buffer.sampleRate,frames=buffer.length,dataSize=frames*channels*2;
  const output=new ArrayBuffer(44+dataSize),view=new DataView(output);let p=0;
  const text=value=>{for(const char of value)view.setUint8(p++,char.charCodeAt(0));};
  text('RIFF');view.setUint32(p,dataSize+36,true);p+=4;text('WAVEfmt ');view.setUint32(p,16,true);p+=4;view.setUint16(p,1,true);p+=2;view.setUint16(p,channels,true);p+=2;view.setUint32(p,sampleRate,true);p+=4;view.setUint32(p,sampleRate*channels*2,true);p+=4;view.setUint16(p,channels*2,true);p+=2;view.setUint16(p,16,true);p+=2;text('data');view.setUint32(p,dataSize,true);p+=4;
  let peak=0;for(let ch=0;ch<channels;ch++){const data=buffer.getChannelData(ch);for(let i=0;i<frames;i++)peak=Math.max(peak,Math.abs(data[i]));}
  const scale=peak>.001?.92/peak:1;
  for(let i=0;i<frames;i++)for(let ch=0;ch<channels;ch++){const value=Math.max(-1,Math.min(1,buffer.getChannelData(ch)[i]*scale));view.setInt16(p,value<0?value*32768:value*32767,true);p+=2;}
  return new Uint8Array(output);
}

async function renderChord(keys,samples){
  const sampleRate=32000,duration=3.6,context=new OfflineAudioContext(2,Math.ceil(sampleRate*duration),sampleRate);
  const compressor=context.createDynamicsCompressor();compressor.threshold.value=-18;compressor.knee.value=20;compressor.ratio.value=3;compressor.attack.value=.004;compressor.release.value=.28;
  const master=context.createGain();master.gain.setValueAtTime(.9,0);master.gain.setValueAtTime(.9,3.02);master.gain.exponentialRampToValueAtTime(.0001,3.56);compressor.connect(master).connect(context.destination);
  const sorted=[...new Set(keys.map(Number).filter(key=>Number.isInteger(key)&&key>=0&&key<24))].sort((a,b)=>a-b);
  sorted.forEach((key,index)=>{
    const source=context.createBufferSource(),gain=context.createGain(),pan=context.createStereoPanner();
    source.buffer=samples[key%12];source.playbackRate.value=key>=12?1:.5;
    const start=.045+index*.0055,level=Math.min(.25,.57/Math.sqrt(Math.max(1,sorted.length)));
    gain.gain.setValueAtTime(level,start);gain.gain.setValueAtTime(level,start+2.75);gain.gain.exponentialRampToValueAtTime(.0001,3.54);
    pan.pan.value=sorted.length===1?0:(index/(sorted.length-1)-.5)*.38;
    source.connect(gain).connect(pan).connect(compressor);source.start(start,Math.min(.008,Math.max(0,source.buffer.duration-.02)));
  });
  return context.startRendering();
}

function defaultGuitarDefinition(symbol){
  const notes=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'],match=String(symbol).match(/^([A-G])([#b]?)(.*)$/);
  if(!match)return {frets:[-1,-1,-1,-1,-1,-1],markers:Array(6).fill('mute'),roots:[]};
  const aliases={Db:'C#',Eb:'D#',Gb:'F#',Ab:'G#',Bb:'A#'},rootName=aliases[match[1]+match[2]]||match[1]+match[2],root=notes.indexOf(rootName),suffix=match[3].split('/')[0];
  const quality=/^maj9|^M9|^Δ9/.test(suffix)?'maj9':/^m9/i.test(suffix)?'m9':/^9/.test(suffix)?'9':/^maj7|^M7|^Δ7/.test(suffix)?'maj7':/^m7/i.test(suffix)?'m7':/^7/.test(suffix)?'7':/^m/i.test(suffix)?'minor':'major';
  const open={C:{major:[-1,3,2,0,1,0],minor:[-1,3,1,0,1,0]},D:{major:[-1,-1,0,2,3,2],minor:[-1,-1,0,2,3,1]},E:{major:[0,2,2,1,0,0],minor:[0,2,2,0,0,0]},G:{major:[3,2,0,0,0,3]},A:{major:[-1,0,2,2,2,0],minor:[-1,0,2,2,1,0]}};
  const eShape={major:[0,2,2,1,0,0],minor:[0,2,2,0,0,0],'7':[0,2,0,1,0,0],m7:[0,2,0,0,0,0],maj7:[0,2,1,1,0,0],'9':[0,2,0,1,0,2],m9:[0,2,0,0,0,2],maj9:[0,2,1,1,0,2]};
  const aShape={major:[-1,0,2,2,2,0],minor:[-1,0,2,2,1,0],'7':[-1,0,2,0,2,0],m7:[-1,0,2,0,1,0],maj7:[-1,0,2,1,2,0],'9':[-1,0,2,0,2,2],m9:[-1,0,2,0,1,2],maj9:[-1,0,2,1,2,2]};
  const eShift=(root-4+12)%12,aShift=(root-9+12)%12,key=notes[root];let frets=open[key]?.[quality];
  if(!frets){const useE=eShift<=aShift,shape=(useE?eShape:aShape)[quality]||eShape.major,shift=useE?eShift:aShift;frets=shape.map(fret=>fret<0?-1:fret+shift);}
  const tuning=[4,9,2,7,11,4],roots=frets.map((fret,string)=>fret>=0&&(tuning[string]+fret)%12===root?string:-1).filter(string=>string>=0);
  return {frets,roots,markers:frets.map((fret,string)=>fret<0?'mute':roots.includes(string)?'root':'open')};
}

async function renderGuitarChord(definition,samples){
  const sampleRate=32000,duration=4.25,context=new OfflineAudioContext(2,Math.ceil(sampleRate*duration),sampleRate);
  const dry=context.createGain(),low=context.createBiquadFilter(),high=context.createBiquadFilter(),compressor=context.createDynamicsCompressor(),master=context.createGain();
  low.type='lowshelf';low.frequency.value=190;low.gain.value=2.4;
  high.type='highshelf';high.frequency.value=5400;high.gain.value=-2.2;
  compressor.threshold.value=-20;compressor.knee.value=18;compressor.ratio.value=2.6;compressor.attack.value=.006;compressor.release.value=.34;
  master.gain.setValueAtTime(.92,0);master.gain.setValueAtTime(.92,3.48);master.gain.exponentialRampToValueAtTime(.0001,4.18);
  dry.connect(low).connect(high).connect(compressor).connect(master).connect(context.destination);
  const impulse=context.createBuffer(2,Math.floor(sampleRate*.72),sampleRate);
  let seed=1729;for(let channel=0;channel<2;channel++){const data=impulse.getChannelData(channel);for(let i=0;i<data.length;i++){seed=(seed*1664525+1013904223)>>>0;const noise=(seed/4294967296)*2-1;data[i]=noise*Math.pow(1-i/data.length,3.4)*.32;}}
  const convolver=context.createConvolver(),wet=context.createGain();convolver.buffer=impulse;wet.gain.value=.075;dry.connect(convolver).connect(wet).connect(compressor);
  const frets=Array.isArray(definition?.frets)?definition.frets.map(Number):[],markers=Array.isArray(definition?.markers)?definition.markers:[];
  const played=frets.map((fret,string)=>({fret,string})).filter(item=>Number.isFinite(item.fret)&&item.fret>=0&&markers[item.string]!=='mute');
  played.forEach((item,playedIndex)=>{
    const source=context.createBufferSource(),gain=context.createGain(),pan=context.createStereoPanner();
    source.buffer=samples[item.string];source.playbackRate.value=Math.pow(2,item.fret/12);
    const start=.055+playedIndex*.026,level=.255-item.string*.006;
    gain.gain.setValueAtTime(level,start);gain.gain.setValueAtTime(level,start+3.18);gain.gain.exponentialRampToValueAtTime(.0001,4.15);
    pan.pan.value=(item.string/5-.5)*.34;
    source.connect(gain).connect(pan).connect(dry);source.start(start,Math.min(.006,Math.max(0,source.buffer.duration-.02)));
  });
  return context.startRendering();
}

async function compress(bytes){
  try{
    const stream=new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return {method:8,bytes:new Uint8Array(await new Response(stream).arrayBuffer())};
  }catch{return {method:0,bytes};}
}

async function zip(entries){
  const locals=[],centrals=[];let offset=0;
  for(const entry of entries){
    const name=encoder.encode(entry.name),raw=entry.bytes,packed=await compress(raw),crc=crc32(raw),time=0,date=0x5821;
    const local=concat([little(0x04034b50,4),little(20,2),little(0,2),little(packed.method,2),little(time,2),little(date,2),little(crc,4),little(packed.bytes.length,4),little(raw.length,4),little(name.length,2),little(0,2),name,packed.bytes]);
    const central=concat([little(0x02014b50,4),little(20,2),little(20,2),little(0,2),little(packed.method,2),little(time,2),little(date,2),little(crc,4),little(packed.bytes.length,4),little(raw.length,4),little(name.length,2),little(0,2),little(0,2),little(0,2),little(0,2),little(0,4),little(offset,4),name]);
    locals.push(local);centrals.push(central);offset+=local.length;
  }
  const directory=concat(centrals),end=concat([little(0x06054b50,4),little(0,2),little(0,2),little(entries.length,2),little(entries.length,2),little(directory.length,4),little(offset,4),little(0,2)]);
  return concat([...locals,directory,end]);
}

async function run(){
  const chords=await fetch('/chords.json').then(response=>response.json()),audioContext=new AudioContext(),samples=[];
  const sourceSamples=instrumentMode==='guitar'?guitarSamples:sampleNames;
  for(let i=0;i<sourceSamples.length;i++){
    status.textContent='Carregando amostras reais de '+(instrumentMode==='guitar'?'violão de aço':'piano')+': '+(i+1)+'/'+sourceSamples.length;
    const url=instrumentMode==='guitar'?'/audio/meta/guitar/'+sourceSamples[i].file:'/audio/meta/piano/INSPiano_Vel03_'+sourceSamples[i]+'_01.ogg';
    const data=await fetch(url).then(response=>response.arrayBuffer());
    samples.push(await audioContext.decodeAudioData(data));
  }
  await audioContext.close();
  const definitionKey=instrumentMode==='guitar'?'violao':'teclado';
  const symbols=Object.keys(chords).filter(symbol=>symbol!=='__catalog'&&Array.isArray(chords[symbol]?.teclado?.keys)&&chords[symbol].teclado.keys.length).sort((a,b)=>a.localeCompare(b,'pt-BR',{numeric:true}));
  const instrumentLabel=instrumentMode==='guitar'?'Violão de aço':'Piano acústico';
  const entries=[],manifest={createdAt:new Date().toISOString(),instrument:instrumentLabel,format:'WAV PCM 16-bit estéreo',sampleRate:32000,chords:{}};
  for(let i=0;i<symbols.length;i++){
    const symbol=symbols[i],definition=instrumentMode==='guitar'?(chords[symbol][definitionKey]||defaultGuitarDefinition(symbol)):chords[symbol][definitionKey],folder=instrumentMode==='guitar'?'violao-aco':'piano',file=folder+'/'+String(i+1).padStart(3,'0')+'-'+safeName(symbol)+'.wav';
    status.textContent='Renderizando acorde '+(i+1)+'/'+symbols.length+': '+symbol;
    const rendered=instrumentMode==='guitar'?await renderGuitarChord(definition,samples):await renderChord(definition.keys,samples);
    entries.push({name:file,bytes:wavBytes(rendered)});manifest.chords[symbol]={file,...(instrumentMode==='guitar'?{frets:definition.frets,markers:definition.markers}:{keys:definition.keys})};
  }
  entries.push({name:'manifesto.json',bytes:encoder.encode(JSON.stringify(manifest,null,2))});
  const description=instrumentMode==='guitar'?'Cada arquivo usa as cordas e casas do desenho de violão salvo no aplicativo. O toque segue sempre da corda grave para a aguda, com equalização e ambiência leves.':'Cada arquivo foi renderizado a partir do desenho de teclado salvo no aplicativo.';
  const collection=instrumentMode==='guitar'?'Meta Steel Guitar':'Meta Piano';
  entries.push({name:'LEIA-ME.txt',bytes:encoder.encode('HOUSE Tangedores - Pacote próprio de acordes de '+(instrumentMode==='guitar'?'violão de aço':'piano')+'\\r\\n\\r\\n'+description+'\\r\\nFonte das amostras: Meta Open Sound - '+collection+' (CC0 / domínio público).\\r\\nhttps://github.com/facebookincubator/Meta-open-sound\\r\\n\\r\\nQuantidade de acordes: '+symbols.length+'\\r\\nFormato: WAV PCM 16-bit, estéreo, 32 kHz.\\r\\n')});
  status.textContent='Compactando '+entries.length+' arquivos...';
  const archive=await zip(entries),response=await fetch('/save',{method:'POST',headers:{'Content-Type':'application/zip','X-Chord-Count':String(symbols.length)},body:archive});
  if(!response.ok)throw new Error(await response.text());status.textContent='Concluído: '+symbols.length+' acordes.';
}
run().catch(async error=>{status.textContent=error.stack||error.message;await fetch('/error',{method:'POST',body:error.stack||error.message}).catch(()=>{});});
</script>`;

await fs.mkdir(outputDir, { recursive: true });
const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'house-piano-chords-'));
let resolveSaved, rejectSaved;
const saved = new Promise((resolve, reject) => { resolveSaved = resolve; rejectSaved = reject; });
const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (request.method === 'GET' && url.pathname === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); response.end(html); return;
    }
    if (request.method === 'GET' && url.pathname === '/chords.json') {
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); response.end(await fs.readFile(path.join(projectRoot, '.data', 'chords.json'))); return;
    }
    if (request.method === 'GET' && url.pathname.startsWith('/audio/')) {
      const audioPath = path.resolve(projectRoot, 'public', '.' + url.pathname);
      const audioRoot = path.resolve(projectRoot, 'public', 'audio');
      if (!audioPath.startsWith(audioRoot + path.sep)) throw new Error('Caminho de áudio inválido.');
      response.writeHead(200, { 'Content-Type': 'audio/ogg', 'Cache-Control': 'no-store' }); response.end(await fs.readFile(audioPath)); return;
    }
    if (request.method === 'POST' && url.pathname === '/save') {
      const chunks = []; for await (const chunk of request) chunks.push(chunk);
      await fs.writeFile(outputFile, Buffer.concat(chunks));
      response.writeHead(200, { 'Content-Type': 'text/plain' }); response.end('ok'); resolveSaved(Number(request.headers['x-chord-count'] || 0)); return;
    }
    if (request.method === 'POST' && url.pathname === '/error') {
      const chunks = []; for await (const chunk of request) chunks.push(chunk);
      const message = Buffer.concat(chunks).toString('utf8'); response.writeHead(500); response.end('erro'); rejectSaved(new Error(message)); return;
    }
    response.writeHead(404); response.end('não encontrado');
  } catch (error) { response.writeHead(500); response.end(error.message); rejectSaved(error); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const chrome = spawn(chromePath, ['--headless=new','--disable-gpu','--no-sandbox','--autoplay-policy=no-user-gesture-required',`--user-data-dir=${tempDir}`,`http://127.0.0.1:${port}/`], { stdio: ['ignore','ignore','pipe'], windowsHide: true });
let chromeErrors = ''; chrome.stderr.on('data', chunk => { chromeErrors += chunk.toString(); });
try {
  const timeout = new Promise((_, reject) => { const timer=setTimeout(() => reject(new Error('Tempo excedido ao gerar os áudios. ' + chromeErrors.slice(-1000))), 180000); timer.unref(); });
  const chordCount = await Promise.race([saved, timeout]);
  const stat = await fs.stat(outputFile);
  console.log(JSON.stringify({ outputFile, chordCount, bytes: stat.size }, null, 2));
} finally {
  if (process.platform === 'win32' && chrome.pid) spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else chrome.kill('SIGKILL');
  await Promise.race([new Promise(resolve => chrome.exitCode !== null ? resolve() : chrome.once('exit', resolve)), new Promise(resolve => setTimeout(resolve, 2500))]);
  server.closeAllConnections?.();
  await new Promise(resolve => server.close(resolve));
  const resolvedTemp = path.resolve(tempDir), resolvedRoot = path.resolve(os.tmpdir());
  if (resolvedTemp.startsWith(resolvedRoot + path.sep)) await fs.rm(resolvedTemp, { recursive: true, force: true }).catch(() => {});
}
process.exit(0);
