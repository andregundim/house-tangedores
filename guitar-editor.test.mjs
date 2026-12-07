import test from 'node:test';
import assert from 'node:assert/strict';
import {renderGuitarEditor,togglePosition,removePosition,cycleMarker,barreGroups,fingerNumber} from './src/guitar-editor.js';

test('as casas vão de 1 a 6; corda solta não desenha dedo', () => {
  const state={frets:[-1,3,2,0,1,0],roots:[1]};
  const svg=renderGuitarEditor(state);
  assert.equal((svg.match(/aria-pressed="true"/g)||[]).length,3);
  assert.equal((svg.match(/data-guitar-fret=/g)||[]).length,36);
  assert.ok(!svg.includes('data-guitar-fret="0"'));
  assert.ok(svg.includes('data-guitar-fret="6"'));
  togglePosition(state,0,1);
  assert.equal(state.frets[0],1);
  assert.equal(fingerNumber(state,0),1);
  togglePosition(state,0,1);
  assert.equal(state.frets[0],1);
  assert.equal(fingerNumber(state,0),2);
});
test('marcadores alternam sem remover a posição e sobrevivem ao salvamento', () => {
  const state={frets:[-1,3,2,0,1,0],markers:['mute','open','open','open','root','open']};
  for(const expected of ['mute','root','open']) {
    cycleMarker(state,1);
    assert.equal(state.markers[1],expected);
    assert.equal(state.frets[1],3);
  }
  assert.equal(renderGuitarEditor(JSON.parse(JSON.stringify(state))),renderGuitarEditor(state));
});
test('colocar dedo após limpar ativa a corda; remover deixa a corda solta', () => {
  const state={frets:Array(6).fill(-1),markers:Array(6).fill('mute')};
  togglePosition(state,2,3);
  assert.equal(state.markers[2],'open');
  assert.equal(state.frets[2],3);
  assert.equal(removePosition(state,2,3),true);
  assert.equal(state.frets[2],0);
  assert.equal(state.markers[2],'open');
});
test('cliques sucessivos numeram a bola de 1 a 5 e reiniciam em 1', () => {
  const state={frets:Array(6).fill(0),fingers:Array(6).fill(0),markers:Array(6).fill('open')};
  for(const expected of [1,2,3,4,5,1]) {
    togglePosition(state,2,4);
    assert.equal(fingerNumber(state,2),expected);
  }
  const svg=renderGuitarEditor(state);
  assert.ok(svg.includes('Corda D, 4ª casa, dedo 1'));
  assert.ok(svg.includes('class="guitar-finger-number"'));
});
test('letras, cordas, dedos e marcadores usam o mesmo eixo; seis casas centralizadas', () => {
  const svg=renderGuitarEditor({frets:[1,2,3,4,5,6],markers:Array(6).fill('root')});
  for(const x of [57,93,129,165,201,237]) {
    assert.ok(svg.includes(`text x="${x}" y="31"`));
    assert.ok(svg.includes(`line x1="${x}" x2="${x}" y1="64"`));
    assert.ok(svg.includes(`circle cx="${x}" cy="390"`));
  }
  for(const y of [88,136,184,232,280,328]) assert.ok(svg.includes(`text x="32" y="${y}"`));
  assert.ok(svg.includes('viewBox="0 0 294 416"'));
});
test('quatro ou mais cordas na mesma casa viram uma única pestana', () => {
  const frets=[1,1,1,1,3,3];
  assert.deepEqual(barreGroups(frets),[{fret:1,strings:[0,1,2,3],first:0,last:3}]);
  const svg=renderGuitarEditor({frets,markers:Array(6).fill('open')});
  assert.equal((svg.match(/class="guitar-barre"/g)||[]).length,1);
  assert.equal((svg.match(/r="12" fill="#fff"/g)||[]).length,2);
  assert.ok(svg.includes('x="45" y="80" width="132" height="16"'));
});
test('o botão direito remove somente a bola escolhida', () => {
  const state={frets:[2,2,2,0,0,0],fingers:[1,2,3,0,0,0],markers:Array(6).fill('open')};
  assert.equal(removePosition(state,2,2),true);
  const svg=renderGuitarEditor(state);
  assert.equal((svg.match(/class="guitar-barre"/g)||[]).length,0);
  assert.equal((svg.match(/r="12" fill="#fff"/g)||[]).length,2);
  assert.equal(state.frets[2],0);
});
test('a pestana permanece enquanto outros dedos são adicionados em casas diferentes', () => {
  const state={frets:Array(6).fill(0),markers:Array(6).fill('open'),barres:[]};
  for(let string=0;string<6;string++) togglePosition(state,string,1);
  assert.deepEqual(state.barres,[{fret:1,first:0,last:5}]);
  togglePosition(state,1,3);
  togglePosition(state,2,3);
  togglePosition(state,3,2);
  const groups=barreGroups(state);
  assert.ok(groups.some(group => group.fret===1 && group.first===0 && group.last===5));
  const svg=renderGuitarEditor(state);
  assert.ok(svg.includes('aria-label="Pestana na 1ª casa"'));
  assert.equal((svg.match(/r="12" fill="#fff"/g)||[]).length,3);
});
test('remover uma bola acima da pestana revela novamente a casa da pestana', () => {
  const state={frets:[1,3,1,1,1,1],fingers:[1,2,1,1,1,1],barres:[{fret:1,first:0,last:5}],markers:Array(6).fill('open')};
  assert.equal(removePosition(state,1,3),true);
  assert.equal(state.frets[1],1);
  assert.equal(state.barres.length,1);
});
test('a sexta casa aceita dedos e pestana', () => {
  const state={frets:[6,6,6,6,0,0],markers:Array(6).fill('open')};
  const svg=renderGuitarEditor(state);
  assert.equal((svg.match(/class="guitar-barre"/g)||[]).length,1);
  assert.ok(svg.includes('aria-label="Pestana na 6ª casa"'));
  assert.ok(svg.includes('y="320"'));
});
