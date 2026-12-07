export const pianoSampleFiles = ['C4','Cs4','D4','Ds4','E4','F4','Fs4','G4','Gs4','A4','As4','B4'];

export const guitarSamples = [
  {midi:40,file:'INSGuitarSteel_StringLowE_Vel02_E2_01.ogg'},
  {midi:45,file:'INSGuitarSteel_StringA_Vel02_A2_01.ogg'},
  {midi:50,file:'INSGuitarSteel_StringD_Vel02_D3_01.ogg'},
  {midi:55,file:'INSGuitarSteel_StringG_Vel02_G3_01.ogg'},
  {midi:59,file:'INSGuitarSteel_StringB_Vel02_B3_01.ogg'},
  {midi:64,file:'INSGuitarSteel_StringHighE_Vel02_E4_01.ogg'},
];

export function guitarVoicingEvents(definition) {
  const frets=Array.isArray(definition?.frets)?definition.frets:[];
  const markers=Array.isArray(definition?.markers)?definition.markers:[];
  return guitarSamples.flatMap((sample,string)=>{
    const fret=Number(frets[string]);
    if(!Number.isFinite(fret)||fret<0||markers[string]==='mute')return [];
    return [{
      string,
      midi:sample.midi+fret,
      sampleMidi:sample.midi,
      url:`/audio/meta/guitar/${sample.file}`,
    }];
  });
}

export function pianoVoicingEvents(definition,pitches=[]) {
  const positions=Array.isArray(definition?.keys)&&definition.keys.length
    ? [...definition.keys].map(Number).filter(position=>Number.isInteger(position)&&position>=0&&position<24).sort((a,b)=>a-b)
    : [...new Set(pitches.map(pitch=>((Number(pitch)%12)+12)%12))].sort((a,b)=>a-b);
  return positions.map(position=>{
    const pitch=position%12;
    return {
      midi:60+position,
      sampleMidi:60+pitch,
      url:`/audio/meta/piano/INSPiano_Vel03_${pianoSampleFiles[pitch]}_01.ogg`,
    };
  });
}

export function sampleForPitch(pitch,instrument) {
  const normalized=((Number(pitch)%12)+12)%12;
  if(instrument==='teclado'){
    return {
      midi:60+normalized,
      sampleMidi:60+normalized,
      url:`/audio/meta/piano/INSPiano_Vel03_${pianoSampleFiles[normalized]}_01.ogg`,
    };
  }
  const midi=48+normalized;
  const sample=guitarSamples.reduce((best,candidate)=>
    Math.abs(candidate.midi-midi)<Math.abs(best.midi-midi)?candidate:best
  ,guitarSamples[0]);
  return {midi,sampleMidi:sample.midi,url:`/audio/meta/guitar/${sample.file}`};
}
