function normalizeYouTubeUrl(value){
  const raw=String(value||'').trim();if(!raw)return '';
  try{const url=new URL(raw);const host=url.hostname.replace(/^www\\./,'').toLowerCase();let id='';
    if(host==='youtu.be')id=url.pathname.slice(1).split(/[/?#]/)[0];
    else if(host==='youtube.com'||host==='m.youtube.com')id=url.searchParams.get('v')||url.pathname.match(/\\/embed\\/([^/?#]+)/)?.[1]||'';
    return /^[A-Za-z0-9_-]{6,20}$/.test(id)?'https://www.youtube.com/watch?v='+id:'';
  }catch{return '';}
}
// Aceita somente campos editáveis; identidade, versão e áudio pertencem ao servidor.
export function proposedSong(update,current,id,now){
  const base=current||{id,createdAt:now,version:0};
  return {...base,title:String(update.title??base.title??'').trim().toLocaleUpperCase('pt-BR'),
    text:String(update.text??base.text??'').replace(/\r\n?/g,'\n'),
    chords:Array.isArray(update.chords)?update.chords:base.chords||[],
    parts:Array.isArray(update.parts)?update.parts:base.parts||[],
    bold:Array.isArray(update.bold)?update.bold:base.bold||[],
    originalKey:String(update.originalKey??base.originalKey??'C'),
    bpm:Math.max(0,Math.min(300,Number(update.bpm??base.bpm)||0)),
    notes:String(update.notes??base.notes??'').trim().slice(0,10000),
    youtubeUrl:normalizeYouTubeUrl(update.youtubeUrl??base.youtubeUrl),
    needsReview:typeof update.needsReview==='boolean'?update.needsReview:Boolean(base.needsReview),
    updatedAt:now};
}
export function reviewConflict(request,current){
  if(['done','rejected'].includes(request.status))return 'Esta solicitação já foi encerrada.';
  if(request.beforeSong&&!current)return 'A música foi excluída. Envie uma nova proposta.';
  if(request.beforeSong&&Number(request.beforeSong.version)!==Number(current.version))return 'A música mudou desde o envio. Revise a versão atual antes de enviar outra proposta.';
  if(!request.beforeSong&&current)return 'Já existe uma música com este identificador.';
  return '';
}
