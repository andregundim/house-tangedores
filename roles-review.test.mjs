import test from 'node:test';
import assert from 'node:assert/strict';
import {userRoles,primaryRole,accessHasRole,studentOnly} from './src/roles.js';
import {proposedSong,reviewConflict} from './src/song-review.js';
test('cargos antigos e combinações preservam permissões',()=>{
  assert.deepEqual(userRoles({role:'editor'}),['editor']);
  const user={role:'member',roles:['member','minister','editor']};
  assert.equal(primaryRole(user),'editor');
  assert.equal(accessHasRole({user},'minister'),true);
  assert.equal(accessHasRole({user},'admin'),false);
  assert.equal(studentOnly({roles:['student','editor']}),false);
  assert.equal(studentOnly({role:'student'}),true);
  assert.deepEqual(userRoles({role:'admin',roles:[]}),['pending']);
  assert.equal(accessHasRole({legacyAdmin:true},'admin'),true);
});
test('proposta preserva identidade e áudio e nunca publica sozinha',()=>{
  const current={id:'musica',title:'ANTIGA',version:3,audio:{url:'/media/audio/existente'}};
  const result=proposedSong({title:'nova',id:'ataque',version:99,audio:{url:'externa'}},current,'outro','agora');
  assert.equal(result.id,'musica');assert.equal(result.version,3);
  assert.deepEqual(result.audio,current.audio);assert.equal(current.title,'ANTIGA');
  assert.equal(result.title,'NOVA');
});
test('revisão não sobrescreve edições mais recentes nem reabre propostas',()=>{
  const req={status:'open',beforeSong:{version:3}};
  assert.equal(reviewConflict(req,{version:3}),'');
  assert.ok(reviewConflict(req,{version:4}));
  assert.ok(reviewConflict(req,null));
  assert.ok(reviewConflict({...req,status:'done'},{version:3}));
  assert.ok(reviewConflict({...req,beforeSong:null},{version:3}));
});
