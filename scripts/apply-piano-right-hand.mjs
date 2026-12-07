import {readFile,writeFile} from 'node:fs/promises';
import {rightHandPianoChord} from '../src/piano-editor.js';

const file=new URL('../.data/chords.json',import.meta.url);
const definitions=JSON.parse(await readFile(file,'utf8'));
const roots=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const qualities=['','m','7','m7','9','m9'];
const inversions=['C/E','C/G','D/F#','D/A','E/G#','G/B','A/E','A/C#'];
const existing=Object.keys(definitions).filter(symbol=>symbol!=='__catalog');
const symbols=new Set([...roots.flatMap(root=>qualities.map(quality=>root+quality)),...inversions,...existing]);

for(const symbol of symbols){
  const teclado=rightHandPianoChord(symbol);
  if(!teclado.keys.length)continue;
  definitions[symbol]={...(definitions[symbol] || {}),teclado};
}

await writeFile(file,`${JSON.stringify(definitions,null,2)}\n`,'utf8');
console.log(`Dedilhado da mao direita aplicado a ${[...symbols].filter(symbol=>rightHandPianoChord(symbol).keys.length).length} acordes existentes.`);
