import test from 'node:test';
import assert from 'node:assert/strict';
import {automaticSongFixes,dedupeSongs,sameChordAt} from './src/song-tools.js';

test('duplicadas mantem a versão com mais cifras',()=>{
  const result=dedupeSongs([
    {id:'sem',title:'Canção Á',text:'letra',chords:[]},
    {id:'com',title:'Cancao A',text:'letra',chords:[{line:0,symbol:'C',position:0}]},
  ]);
  assert.deepEqual(result.songs.map(song=>song.id),['com']);
  assert.deepEqual(result.removed.map(song=>song.id),['sem']);
});

test('duplicadas ignoram a indicação de tom no fim do título',()=>{
  const result=dedupeSongs([
    {id:'sem',title:'Grande é o Senhor',text:'Grande é o Senhor',chords:[]},
    {id:'com',title:'GRANDE É O SENHOR (A)',text:'Grande é o Senhor',chords:[{line:0,position:0,symbol:'A'}]},
    {id:'outra',title:'Outra música - D',text:'Outra música',chords:[]},
  ]);
  assert.deepEqual(result.songs.map(song=>song.id),['com','outra']);
  assert.equal(result.removed[0].id,'sem');
});

test('ajustes corrigem acidentes e copiam cifras para frase igual',()=>{
  const result=automaticSongFixes({
    text:'Meu amor\nMeu amor\n---',parts:['Coro','Coro','Coro'],bold:[[],[],[]],
    chords:[{line:0,symbol:'Cm#',position:0}],
  });
  assert.equal(result.song.text,'Meu amor\nMeu amor');
  assert.equal(result.song.chords[0].symbol,'C#m');
  assert.equal(result.song.chords[1].line,1);
  assert.deepEqual(result.report,{normalizedChords:1,removedLines:1,copiedLines:1});
});

test('detecta somente a mesma cifra na mesma posição',()=>{
  assert.equal(sameChordAt([{line:2,symbol:'Cm#',position:5}],{line:2,symbol:'C#m',position:6}),true);
  assert.equal(sameChordAt([{line:2,symbol:'C#m',position:5}],{line:3,symbol:'C#m',position:5}),false);
});
