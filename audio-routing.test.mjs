import test from 'node:test';
import assert from 'node:assert/strict';
import {guitarSamples,guitarVoicingEvents,pianoVoicingEvents,sampleForPitch} from './src/audio-routing.js';

test('as gravações do violão usam as oitavas MIDI reais',()=>{
  assert.deepEqual(guitarSamples.map(sample=>sample.midi),[40,45,50,55,59,64]);
  assert.ok(guitarSamples.every(sample=>sample.file.includes('GuitarSteel')));
});

test('teclado seleciona exclusivamente uma gravação de piano',()=>{
  const sample=sampleForPitch(2,'teclado');
  assert.match(sample.url,/\/audio\/meta\/piano\//);
  assert.equal(sample.midi,62);
  assert.equal(sample.sampleMidi,62);
});

test('violão seleciona exclusivamente uma gravação de violão',()=>{
  const sample=sampleForPitch(2,'violao');
  assert.match(sample.url,/\/audio\/meta\/guitar\//);
  assert.equal(sample.midi,50);
  assert.equal(sample.sampleMidi,50);
});

test('violão toca o desenho real corda por corda, da grave para a aguda',()=>{
  const events=guitarVoicingEvents({
    frets:[-1,3,2,0,1,0],
    markers:['mute','root','open','open','open','open'],
  });
  assert.deepEqual(events.map(event=>event.string),[1,2,3,4,5]);
  assert.deepEqual(events.map(event=>event.midi),[48,52,55,60,64]);
  assert.ok(events.every(event=>event.url.includes('/guitar/INSGuitarSteel_')));
});

test('violão ignora toda corda marcada como abafada',()=>{
  const events=guitarVoicingEvents({frets:[3,2,0,0,0,3],markers:['mute','open','open','open','open','open']});
  assert.deepEqual(events.map(event=>event.string),[1,2,3,4,5]);
});

test('piano respeita as oitavas e a ordem das teclas desenhadas',()=>{
  const events=pianoVoicingEvents({keys:[16,7,12]},[]);
  assert.deepEqual(events.map(event=>event.midi),[67,72,76]);
  assert.deepEqual(events.map(event=>event.sampleMidi),[67,60,64]);
});
