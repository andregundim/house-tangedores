import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {dedupeSongs} from '../src/song-tools.js';

const root=dirname(dirname(fileURLToPath(import.meta.url)));
const source=join(root,'.data','songs.json');
const backupDir=join(root,'.data','backups');
const original=await readFile(source,'utf8');
const songs=JSON.parse(original);
const result=dedupeSongs(songs);
await mkdir(backupDir,{recursive:true});
const stamp=new Date().toISOString().replace(/[:.]/g,'-');
const backup=join(backupDir,`songs-before-dedupe-${stamp}.json`);
await writeFile(backup,original,'utf8');
await writeFile(source,`${JSON.stringify(result.songs,null,2)}\n`,'utf8');
console.log(JSON.stringify({before:songs.length,after:result.songs.length,removed:result.removed.length,backup},null,2));
