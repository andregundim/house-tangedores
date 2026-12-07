import test from 'node:test';
import assert from 'node:assert/strict';
import {pianoKeys,pianoFingerNumber,togglePianoKey,removePianoKey,renderPianoKeyboard,rightHandPianoChord} from './src/piano-editor.js';

test('o teclado tem duas oitavas com teclas brancas e pretas na ordem correta',()=>{
  assert.equal(pianoKeys.length,24);
  assert.equal(pianoKeys.filter(key=>key.white).length,14);
  assert.equal(pianoKeys.filter(key=>!key.white).length,10);
  assert.deepEqual(pianoKeys.slice(0,13).map(key=>key.name),['C','C#','D','D#','E','F','F#','G','G#','A','A#','B','C']);
});

test('cada tecla percorre os dedos 1 a 5 e volta ao 1',()=>{
  const state={keys:[],keyFingers:Array(24).fill(0)};
  for(const expected of [1,2,3,4,5,1]){
    togglePianoKey(state,4);
    assert.equal(pianoFingerNumber(state,4),expected);
  }
  assert.deepEqual(state.keys,[4]);
});

test('o botão direito remove somente a tecla escolhida',()=>{
  const state={keys:[0,4,7],keyFingers:Array(24).fill(1)};
  assert.equal(removePianoKey(state,4),true);
  assert.deepEqual(state.keys,[0,7]);
  assert.equal(state.keyFingers[4],0);
});

test('o desenho identifica todas as teclas e usa bolas opostas',()=>{
  const html=renderPianoKeyboard({keys:[0,1,12],keyFingers:[1,5,...Array(10).fill(0),3]},true);
  assert.equal((html.match(/data-piano-key=/g)||[]).length,24);
  assert.equal((html.match(/piano-editor-white/g)||[]).length,15);
  assert.equal((html.match(/piano-editor-black/g)||[]).length,11);
  assert.equal((html.match(/piano-finger-ball/g)||[]).length,3);
  assert.ok(html.includes('C#, 1ª oitava, dedo 5'));
  assert.equal((html.match(/--label-left:/g)||[]).length,24);
  assert.ok(html.indexOf('piano-editor-labels') < html.indexOf('piano-editor-keys'));
});

test('preenche acorde maior com dedilhado da mao direita 1-3-5',()=>{
  const chord=rightHandPianoChord('D');
  assert.deepEqual(chord.keys,[2,6,9]);
  assert.deepEqual(chord.keys.map(key=>chord.keyFingers[key]),[1,3,5]);
});

test('preenche acordes de quatro notas com dedilhado 1-2-3-5',()=>{
  const chord=rightHandPianoChord('Cmaj7');
  assert.deepEqual(chord.keys,[0,4,7,11]);
  assert.deepEqual(chord.keys.map(key=>chord.keyFingers[key]),[1,2,3,5]);
});

test('respeita dedilhado das inversoes existentes',()=>{
  const first=rightHandPianoChord('C/E');
  assert.deepEqual(first.keys,[4,7,12]);
  assert.deepEqual(first.keys.map(key=>first.keyFingers[key]),[1,2,5]);
  const second=rightHandPianoChord('D/A');
  assert.deepEqual(second.keys,[9,14,18]);
  assert.deepEqual(second.keys.map(key=>second.keyFingers[key]),[1,3,5]);
});

test('preenche os cinco dedos nos acordes com nona',()=>{
  const chord=rightHandPianoChord('Cm9');
  assert.deepEqual(chord.keys,[0,3,7,10,14]);
  assert.deepEqual(chord.keys.map(key=>chord.keyFingers[key]),[1,2,3,4,5]);
});

test('mantem o dedo ligado ao grau do acorde com nona no fim do teclado',()=>{
  const chord=rightHandPianoChord('B9');
  assert.equal(chord.keyFingers[11],1);
  assert.equal(chord.keyFingers[15],2);
  assert.equal(chord.keyFingers[18],3);
  assert.equal(chord.keyFingers[21],4);
  assert.equal(chord.keyFingers[1],5);
});
