import {normalizeChordSymbol} from './score.js';

export function normalizedSongTitle(value) {
  return String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/\s*(?:[-\u2013\u2014]\s*|\(\s*)([A-G](?:#|b)?m?)(?:\s*\))?\s*$/i,'')
    .toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]+/g,' ').trim();
}

function musicalScore(song) {
  const chordCount=Array.isArray(song?.chords)?song.chords.length:0;
  const chordedLines=new Set((song?.chords || []).map(chord=>chord.line)).size;
  return chordCount*1000+chordedLines*100+String(song?.text || '').trim().length;
}

export function dedupeSongs(songs) {
  const groups=new Map();
  for(const song of songs || []){
    const key=normalizedSongTitle(song.title)||`__${song.id}`;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(song);
  }
  const kept=[];
  const removed=[];
  for(const group of groups.values()){
    const ordered=[...group].sort((left,right)=>musicalScore(right)-musicalScore(left)||String(right.updatedAt||'').localeCompare(String(left.updatedAt||'')));
    const winner={...ordered[0]};
    for(const duplicate of ordered.slice(1)){
      if(!winner.audio&&duplicate.audio)winner.audio=duplicate.audio;
      removed.push(duplicate);
    }
    kept.push(winner);
  }
  return {songs:kept,removed};
}

function phraseKey(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]+/g,' ').trim();
}

export function automaticSongFixes(song) {
  const source=structuredClone(song || {});
  const lines=String(source.text || '').split('\n');
  const parts=Array.isArray(source.parts)?source.parts:[];
  const bold=Array.isArray(source.bold)?source.bold:[];
  const chords=(source.chords || []).map(chord=>({...chord,symbol:normalizeChordSymbol(chord.symbol)}));
  const normalizedChords=chords.filter((chord,index)=>(source.chords?.[index]?.symbol || '')!==chord.symbol).length;
  const rows=lines.map((text,index)=>({text,part:parts[index] || 'Estrofe',bold:bold[index] || [],chords:chords.filter(chord=>chord.line===index)}));
  let removedLines=0;
  const cleaned=[];
  for(const row of rows){
    const hasLetters=/[A-Za-zÀ-ÿ]/.test(row.text);
    const disposable=row.text.trim()&&!hasLetters&&!row.chords.length;
    if(disposable){removedLines++;continue;}
    if(!row.text.trim()&&!row.chords.length&&cleaned.at(-1)&&!cleaned.at(-1).text.trim()&&!cleaned.at(-1).chords.length){removedLines++;continue;}
    cleaned.push(row);
  }
  const examples=new Map();
  for(const row of cleaned){
    const key=phraseKey(row.text);
    if(key&&row.chords.length>(examples.get(key)?.chords.length || 0))examples.set(key,row);
  }
  let copiedLines=0;
  for(const row of cleaned){
    if(row.chords.length)continue;
    const example=examples.get(phraseKey(row.text));
    if(!example?.chords.length)continue;
    const sourceLeading=example.text.match(/^\s*/)?.[0].length || 0;
    const targetLeading=row.text.match(/^\s*/)?.[0].length || 0;
    row.chords=example.chords.map(chord=>({...chord,position:Math.max(0,(Number(chord.position)||0)-sourceLeading+targetLeading)}));
    copiedLines++;
  }
  source.text=cleaned.map(row=>row.text).join('\n');
  source.parts=cleaned.map(row=>row.part);
  source.bold=cleaned.map(row=>row.bold);
  source.chords=cleaned.flatMap((row,line)=>row.chords.map(chord=>({...chord,line})));
  return {song:source,report:{normalizedChords,removedLines,copiedLines}};
}

export function sameChordAt(chords,candidate,tolerance=2) {
  return (chords || []).some(chord=>normalizeChordSymbol(chord.symbol)===normalizeChordSymbol(candidate.symbol)
    && Number(chord.line ?? 0)===Number(candidate.line ?? 0)
    && Math.abs(Number(chord.position || 0)-Number(candidate.position || 0))<=tolerance);
}
