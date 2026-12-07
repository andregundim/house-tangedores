import test from 'node:test';
import assert from 'node:assert/strict';
import {copyChordLine,pasteChordLine} from './src/phrase-editor.js';
import {chordX} from './src/score.js';

const measure=text=>String(text).length*10;

test('copia e cola uma linha de cifras nas mesmas posições horizontais',()=>{
  const source={text:'Primeira frase de teste',bold:[],chords:[
    {symbol:'C',position:2,fine:.2},
    {symbol:'G/B',position:12,fine:-.1},
  ]};
  const clipboard=copyChordLine(source,measure);
  const target={text:'Outra letra completamente diferente',bold:[],chords:[]};
  target.chords=pasteChordLine(target,clipboard,measure);
  assert.deepEqual(
    target.chords.map(chord=>chordX(chord,target.text,measure,target.bold)),
    source.chords.map(chord=>chordX(chord,source.text,measure,source.bold)),
  );
  assert.deepEqual(target.chords.map(chord=>chord.symbol),['C','G/B']);
});
