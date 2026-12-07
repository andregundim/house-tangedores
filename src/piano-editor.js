const names = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const whitePitchClasses = new Set([0,2,4,5,7,9,11]);

const rightHandInversions = {
  'C/E':[1,2,5], 'C/G':[1,3,5],
  'D/F#':[1,2,5], 'D/A':[1,3,5],
  'E/G#':[1,2,5], 'G/B':[1,2,5],
  'A/C#':[1,3,5], 'A/E':[1,3,5],
};

function pianoChordParts(symbol) {
  const match=String(symbol || '').replaceAll('♯','#').replaceAll('♭','b').match(/^([A-G])([#b]?)(.*)$/);
  if(!match)return null;
  const pitchClass={C:0,D:2,E:4,F:5,G:7,A:9,B:11}[match[1]]+(match[2]==='#'?1:match[2]==='b'?-1:0);
  const slash=match[3].match(/^(.*)\/([A-G])([#b]?)$/);
  const suffix=slash?slash[1]:match[3];
  const bass=slash?({C:0,D:2,E:4,F:5,G:7,A:9,B:11}[slash[2]]+(slash[3]==='#'?1:slash[3]==='b'?-1:0)+12)%12:null;
  let intervals;
  if(/^m9$/i.test(suffix))intervals=[0,3,7,10,14];
  else if(/^9$/i.test(suffix))intervals=[0,4,7,10,14];
  else if(/^(?:maj7|M7|Δ7)$/i.test(suffix))intervals=[0,4,7,11];
  else if(/^m7$/i.test(suffix))intervals=[0,3,7,10];
  else if(/^7$/i.test(suffix))intervals=[0,4,7,10];
  else if(/^m$/i.test(suffix))intervals=[0,3,7];
  else if(suffix==='')intervals=[0,4,7];
  else return null;
  return {root:(pitchClass+12)%12,intervals,bass};
}

/** PianoChord.org right-hand fingering for the chord families used by the app. */
export function rightHandPianoChord(symbol) {
  const parts=pianoChordParts(symbol);
  if(!parts)return {keys:[],keyFingers:Array(24).fill(0)};
  let notes=parts.intervals.map(interval=>parts.root+interval);
  if(parts.bass!==null){
    const bassIndex=notes.findIndex(note=>note%12===parts.bass);
    if(bassIndex>=0){
      notes=[...notes.slice(bassIndex),...notes.slice(0,bassIndex).map(note=>note+12)];
      while(notes[0]>=12)notes=notes.map(note=>note-12);
    }
  }
  const fingers=rightHandInversions[symbol] || (notes.length===3?[1,3,5]:notes.length===4?[1,2,3,5]:[1,2,3,4,5]);
  // The diagram has two octaves. Ninth chords rooted at A#/B are shown in a
  // compact position, but each finger stays associated with its chord degree.
  const placedNotes=notes.map((position,index)=>({position:position>23?position%12:position,finger:fingers[index] || Math.min(index+1,5)}));
  const keyFingers=Array(24).fill(0);
  placedNotes.forEach(({position,finger})=>{keyFingers[position]=finger;});
  return {keys:placedNotes.map(note=>note.position).sort((a,b)=>a-b),keyFingers};
}

export const pianoKeys = Array.from({length:24}, (_,position) => ({
  position,
  name:names[position % 12],
  octave:Math.floor(position / 12) + 1,
  white:whitePitchClasses.has(position % 12),
}));

function ensureKeyFingers(state) {
  if (!Array.isArray(state.keyFingers)) {
    const selected = new Set(state.keys || []);
    state.keyFingers = Array.from({length:24},(_,position)=>selected.has(position) ? 1 : 0);
  }
}

export function pianoFingerNumber(state, position) {
  const number=Number(state.keyFingers?.[position]);
  return number>=1 && number<=5 ? number : 1;
}

export function togglePianoKey(state, position) {
  ensureKeyFingers(state);
  const selected=new Set(state.keys || []);
  if (selected.has(position)) {
    state.keyFingers[position]=pianoFingerNumber(state,position)%5+1;
  } else {
    selected.add(position);
    state.keys=[...selected].sort((a,b)=>a-b);
    state.keyFingers[position]=1;
  }
}

export function removePianoKey(state, position) {
  const selected=new Set(state.keys || []);
  if (!selected.delete(position)) return false;
  ensureKeyFingers(state);
  state.keys=[...selected].sort((a,b)=>a-b);
  state.keyFingers[position]=0;
  return true;
}

function keyMarkup(key,state,interactive) {
  const selected=(state.keys || []).includes(key.position);
  const number=pianoFingerNumber(state,key.position);
  const tag=interactive?'button':'span';
  const attrs=interactive
    ? `type="button" data-piano-key="${key.position}" aria-label="${key.name}, ${key.octave}ª oitava${selected ? `, dedo ${number}` : ''}" aria-pressed="${selected}"`
    : `aria-label="${key.name}${selected ? `, dedo ${number}` : ''}"`;
  return `<${tag} ${attrs} class="piano-editor-key piano-editor-${key.white?'white':'black'} ${selected?'selected':''}"${key.white?'':` style="--key-left:${key.left}%"`}>
    ${selected?`<span class="piano-finger-ball">${number}</span>`:''}
  </${tag}>`;
}

export function renderPianoKeyboard(state, interactive=true) {
  const whites=pianoKeys.filter(key=>key.white);
  const blackPositions=pianoKeys.filter(key=>!key.white).map(key=>{
    const whiteBefore=pianoKeys.slice(0,key.position).filter(item=>item.white).length;
    return {...key,left:whiteBefore/whites.length*100};
  });
  const positionedKeys=pianoKeys.map(key=>{
    if(!key.white)return blackPositions.find(item=>item.position===key.position);
    const whiteIndex=whites.findIndex(item=>item.position===key.position);
    return {...key,left:(whiteIndex+.5)/whites.length*100};
  });
  return `<div class="piano-editor-scroll"><div class="piano-editor-board" role="group" aria-label="Teclado de duas oitavas">
    <div class="piano-editor-labels" aria-hidden="true">${positionedKeys.map(key=>`<span style="--label-left:${key.left}%">${key.name}</span>`).join('')}</div>
    <div class="piano-editor-keys">
      <div class="piano-editor-whites">${whites.map(key=>keyMarkup(key,state,interactive)).join('')}</div>
      <div class="piano-editor-blacks">${blackPositions.map(key=>keyMarkup(key,state,interactive)).join('')}</div>
    </div>
  </div></div>`;
}

export function bindPianoEditor(host,state) {
  const paint=()=>{host.innerHTML=renderPianoKeyboard(state,true);};
  const keyFrom=target=>target.closest('[data-piano-key]');
  host.onclick=event=>{
    const key=keyFrom(event.target);
    if(!key)return;
    togglePianoKey(state,Number(key.dataset.pianoKey));
    paint();
    host.querySelector(`[data-piano-key="${key.dataset.pianoKey}"]`)?.focus({preventScroll:true});
  };
  host.oncontextmenu=event=>{
    const key=keyFrom(event.target);
    if(!key||!removePianoKey(state,Number(key.dataset.pianoKey)))return;
    event.preventDefault();
    paint();
    host.querySelector(`[data-piano-key="${key.dataset.pianoKey}"]`)?.focus({preventScroll:true});
  };
}
