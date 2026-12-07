import {bindChordTrack,isUndo} from './editor-gestures.js';
import { parts, isChord, normalizeChordSymbol, originalKeyFromFirstPhrase, parseScore, packRows, unpackRows, chordX, placeChord, bindDrag, lyricHtml, transposeChord } from './score.js';
import {sameChordAt} from './song-tools.js';

function selectionInside(field) {
  const selection = window.getSelection();
  if (!selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  return field.contains(range.commonAncestorContainer) ? range.cloneRange() : null;
}

function readLyric(field, row) {
  const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
  row.text = '';
  row.bold = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const start = row.text.length;
    row.text += node.data.replace(/\u00a0/g, ' ');
    if (start < row.text.length && getComputedStyle(node.parentElement).fontWeight >= 600) {
      const previous = row.bold.at(-1);
      if (previous?.[1] === start) previous[1] = row.text.length;
      else row.bold.push([start,row.text.length]);
    }
  }
}

let copied;
let editorClipboard;
export function copyChordLine(row,measure) {
  return row.chords.map(chord=>({chord:structuredClone(chord),x:chordX(chord,row.text,measure,row.bold)}));
}
export function pasteChordLine(row,clipboard,measure) {
  return (clipboard || []).map(item=>{
    const chord=structuredClone(item.chord);
    placeChord(chord,row.text,item.x,measure,row.bold);
    return chord;
  });
}
export function editPhrases(host, song, focusLine, esc, measure) {
  let rows = unpackRows(song);
  let line = Math.max(0, Math.min(focusLine || 0, rows.length - 1));
  let chosen = -1;
  let selectedChords = new Map();
  let selectedRows = new Set();
  let copyScope = {type:'chord-line',line};
  host.innerHTML = `
    <div class="phrase-controls">
      <div class="editor-tools-heading"><span>Ferramentas</span><strong>Letra e cifras</strong></div>
      <label class="form-label">Parte da frase<select data-part><option value="">Sem parte</option>${parts.map(p => '<option>'+p+'</option>').join('')}</select></label>
      <div class="phrase-actions">
        <button type="button" data-act="bold"><strong>Negrito</strong></button>
        <button type="button" data-act="insert">Inserir frase abaixo</button>
        <button type="button" data-act="copy">Copiar frase</button>
        <button type="button" data-act="paste">Colar frase abaixo</button>
        <button type="button" data-act="remove">Excluir frase</button>
      </div>
      <div class="chord-controls">
        <label class="form-label">Cifra<input data-symbol placeholder="Ex. Dm7" maxlength="32"></label>
        <button type="button" data-act="add">Adicionar cifra</button>
        <button type="button" data-act="change">Alterar cifra</button>
        <button type="button" data-act="left" aria-label="Mover cifra para a esquerda">←</button>
        <button type="button" data-act="right" aria-label="Mover cifra para a direita">→</button>
        <button type="button" data-act="drop">Excluir cifra</button>
      </div>
      <details><summary>Colar trecho com letra e cifras</summary>
      <label class="form-label">Cole as cifras acima das frases ou entre colchetes na letra<textarea data-external rows="4"></textarea></label>
      <button type="button" data-act="external">Inserir trecho</button></details>
      <small role="status" data-status></small>
    </div>
    <div class="score-editor-panel"><div class="score-editor-heading"><span>Editor visual</span><strong>Selecione a linha, a letra, as cifras ou o conjunto completo</strong></div><div class="score-paper"></div></div>
    <details class="phrase-help-details"><summary aria-label="Abrir instruções do editor">i</summary><div><strong>Ferramentas do editor</strong><ul><li>Clique na faixa de cifras ou na frase para escolher exatamente o que será copiado.</li><li>Shift permite selecionar várias cifras ou vários conjuntos de frase e cifras.</li><li>Ctrl+C copia a seleção; Ctrl+V cola no local escolhido; Ctrl+Z desfaz.</li><li>Delete ou Backspace apaga as cifras selecionadas.</li><li>Três cliques na faixa vazia adicionam um acorde naquela posição.</li><li>Arraste uma cifra para ajustar seu alinhamento horizontal com a letra.</li><li>O seletor Parte da frase classifica todos os conjuntos selecionados.</li></ul></div></details>`;
  const get = selector => host.querySelector(selector);
  const paper = get('.score-paper');
  const form = host.closest('form');
  const title = form.querySelector('#edit-title');
  const key = form.querySelector('#edit-key');
  const history = [];
  function remember() {
    history.push({rows:structuredClone(rows),line,chosen,title:title.value,key:key.value});
    if (history.length > 80) history.shift();
  }
  title.onbeforeinput = remember;
  let previousKey = key.value;
  key.onchange = () => {
    remember();
    const names = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
    const noteIndex = value => names.indexOf(String(value).replace('Db','C#').replace('Eb','D#').replace('Gb','F#').replace('Ab','G#').replace('Bb','A#'));
    let shift = noteIndex(key.value) - noteIndex(previousKey);
    if (shift > 6) shift -= 12;
    if (shift < -6) shift += 12;
    if (shift) rows.forEach(row => row.chords.forEach(chord => { chord.symbol = transposeChord(chord.symbol, shift, ['F','Bb','Eb','Ab','Db'].includes(key.value)); }));
    history.at(-1).key = previousKey;
    previousKey = key.value;
    display();
  };
  form.onkeydown = event => {
    if (event.isComposing) return;
    const command=(event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey?event.key.toLowerCase():'';
    const editingText=event.target.closest('input,textarea,select,.chord-entry-popover');
    const lyricTarget=event.target.closest('.score-lyric');
    if ((command==='c'||command==='v')&&(!editingText||lyricTarget)) {
      event.preventDefault();
      if(event.repeat)return;
      if(command==='c'){
        editorClipboard=buildClipboard();
        if(!editorClipboard)return;
        get('[data-status]').textContent=clipboardMessage(editorClipboard.type,'copied');
        return;
      }
      if(!editorClipboard)return;
      remember();
      pasteClipboard();
      display();
      paper.querySelector('[data-row="'+line+'"]')?.focus({preventScroll:true});
      get('[data-status]').textContent=clipboardMessage(editorClipboard.type,'pasted');
      return;
    }
    const scratch = event.target.closest('[data-symbol],[data-external],.chord-entry-popover');
    if (scratch) return;
    if (isUndo(event)) {
      event.preventDefault();
      const previous = history.pop();
      if (!previous) return;
      const typing = event.target.closest('.score-lyric');
      rows = previous.rows; line = previous.line; chosen = previous.chosen;
      title.value = previous.title; previousKey = key.value = previous.key;
      display();
      if (typing) {
        activeInput().focus();
        const range = document.createRange();
        range.selectNodeContents(activeInput());
        range.collapse(false);
        const selection = window.getSelection();
        selection.removeAllRanges(); selection.addRange(range);
      } else if (chosen >= 0) focusChord();
      else if (!form.contains(document.activeElement)) get('[data-part]').focus();
      return;
    }
    if (!['Backspace','Delete'].includes(event.key) || (!selectedChords.size && chosen < 0) || event.target.closest('input,textarea,select,[contenteditable]')) return;
    event.preventDefault();
    if (!event.repeat) dropSelectedChords();
  };
  function focusChord() {
    paper.querySelector('[data-row="'+line+'"] [data-note="'+chosen+'"]')?.focus({preventScroll:true});
  }
  function selectedChordEntries() {
    return [...selectedChords.entries()].flatMap(([row,indexes]) => [...indexes].map(index => ({row,index})))
      .sort((a,b) => a.row-b.row || a.index-b.index);
  }
  function clearSelections() {
    selectedChords.clear();
    selectedRows.clear();
  }
  function selectChord(row,index,additive=false) {
    if(!additive) clearSelections();
    else selectedRows.clear();
    const indexes=selectedChords.get(row)||new Set();
    if(additive&&indexes.has(index))indexes.delete(index);else indexes.add(index);
    if(indexes.size)selectedChords.set(row,indexes);else selectedChords.delete(row);
    line=row;
    const entries=selectedChordEntries();
    chosen=entries.length===1?entries[0].index:entries.length?index:-1;
    copyScope={type:'chords',line};
  }
  function selectRow(row,additive=false) {
    if(!additive){clearSelections();selectedRows.add(row);}
    else {
      selectedChords.clear();
      if(selectedRows.has(row))selectedRows.delete(row);else selectedRows.add(row);
    }
    line=row;chosen=-1;copyScope={type:'groups',line};
  }
  function buildClipboard() {
    if(selectedRows.size)return {type:'groups',rows:[...selectedRows].sort((a,b)=>a-b).map(index=>structuredClone(rows[index]))};
    const entries=selectedChordEntries();
    if(entries.length)return {type:'chords',items:entries.map(({row,index})=>({chord:structuredClone(rows[row].chords[index]),x:chordX(rows[row].chords[index],rows[row].text,measure,rows[row].bold)}))};
    if(copyScope.type==='lyric-line')return {type:'lyric-line',text:rows[line].text,bold:structuredClone(rows[line].bold||[])};
    return {type:'chord-line',items:copyChordLine(rows[line],measure)};
  }
  function clipboardMessage(type,action) {
    const labels={groups:'Conjunto de frases e cifras',chords:'Cifras selecionadas','lyric-line':'Linha de letra','chord-line':'Linha de cifras'};
    return `${labels[type]||'Conteúdo'} ${action==='copied'?'copiado':'colado'}${type==='groups'?'s':''}.`;
  }
  function pasteClipboard() {
    const row=rows[line];
    if(editorClipboard.type==='chord-line')row.chords=pasteChordLine(row,editorClipboard.items,measure);
    else if(editorClipboard.type==='chords') {
      for(const item of editorClipboard.items){
        const chord=structuredClone(item.chord);placeChord(chord,row.text,item.x,measure,row.bold);
        if(!sameChordAt(row.chords,chord))row.chords.push(chord);
      }
    } else if(editorClipboard.type==='lyric-line') {
      row.text=editorClipboard.text;row.bold=structuredClone(editorClipboard.bold||[]);
    } else if(editorClipboard.type==='groups') {
      const after=selectedRows.size?Math.max(...selectedRows):line;
      rows.splice(after+1,0,...editorClipboard.rows.map(item=>structuredClone(item)));
      line=after+1;
    }
    clearSelections();chosen=-1;copyScope={type:editorClipboard.type==='lyric-line'?'lyric-line':'chord-line',line};
  }
  function dropSelectedChords() {
    remember();
    const entries=selectedChordEntries();
    if(entries.length){
      const byRow=new Map();
      entries.forEach(({row,index})=>{if(!byRow.has(row))byRow.set(row,[]);byRow.get(row).push(index);});
      for(const [row,indexes] of byRow)indexes.sort((a,b)=>b-a).forEach(index=>rows[row].chords.splice(index,1));
    }else if(chosen>=0)rows[line].chords.splice(chosen,1);
    clearSelections();chosen=-1;copyScope={type:'chord-line',line};display();
  }
  function deselectChord(strip,focusStrip=false) {
    const pressed = [...paper.querySelectorAll('.score-chip[aria-pressed="true"]')];
    pressed.forEach(item=>item.setAttribute('aria-pressed','false'));
    if (pressed.includes(document.activeElement)) document.activeElement.blur();
    chosen = -1;
    selectedChords.clear();
    selectedRows.clear();
    paper.querySelectorAll('.group-selected').forEach(item=>item.classList.remove('group-selected'));
    paper.querySelectorAll('[data-select-group][aria-pressed="true"]').forEach(item=>item.setAttribute('aria-pressed','false'));
    paper.querySelectorAll('.copy-selected').forEach(item=>item.classList.remove('copy-selected'));
    if (strip) {
      paper.querySelector('.score-strip.current')?.classList.remove('current');
      strip.classList.add('current');
      line = Number(strip.dataset.row);
      copyScope={type:'chord-line',line};
      strip.querySelector('.score-track')?.classList.add('copy-selected');
      if(focusStrip)strip.focus({preventScroll:true});
    }
    syncControls();
  }
  // Keep the track mounted so its triple-click counter survives deselection.
  paper.addEventListener('click', event => {
    if (event.target.closest('[data-note], [data-select-group], .chord-entry-popover, .score-lyric')) return;
    deselectChord(event.target.closest('[data-row]'),true);
  }, true);
  let lastRange;
  get('[data-act=bold]').onmousedown = event => event.preventDefault();
  function toggleBold() {
    const field = activeInput();
    const range = selectionInside(field) || (lastRange && field.contains(lastRange.commonAncestorContainer) ? lastRange : document.createRange());
    if (range.collapsed) range.selectNodeContents(field);
    if (!range.toString()) return;
    field.focus();
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    document.execCommand('styleWithCSS', false, false);
    document.execCommand('bold');
    field.oninput();
  }
  function display() {
    const detectedKey = originalKeyFromFirstPhrase(packRows(rows), key.value);
    if ([...key.options].some(option => option.value === detectedKey)) {
      key.value = detectedKey;
      previousKey = detectedKey;
    }
    paper.innerHTML = rows.map((row,i) => {
      const heading = row.part && (i === 0 || row.part !== rows[i-1].part);
      const chips = row.chords.map((chord,j) => {
        const left = chordX(chord,row.text,measure,row.bold);
        const pressed=selectedChords.get(i)?.has(j)||(line===i&&chosen===j&&!selectedChords.size);
        return `<button type="button" class="score-chip" data-note="${j}" aria-pressed="${pressed}" style="left:${left}px">${esc(chord.symbol)}</button>`;
      }).join('');
      const groupSelected=selectedRows.has(i);
      return `${heading ? '<h3>'+esc(row.part)+'</h3>' : ''}<div class="score-strip ${line===i?'current':''} ${groupSelected?'group-selected':''}" data-row="${i}" tabindex="0">
        <button type="button" class="score-group-selector" data-select-group aria-pressed="${groupSelected}" title="Selecionar frase e cifras" aria-label="Selecionar conjunto ${i+1}"><span>✓</span></button>
        <div class="score-track ${copyScope.type==='chord-line'&&line===i?'copy-selected':''}">${chips}</div><div class="score-lyric ${copyScope.type==='lyric-line'&&line===i?'copy-selected':''}" contenteditable="true" role="textbox" aria-label="Letra da frase ${i + 1}" data-placeholder="Digite a letra…">${lyricHtml(row.text,row.bold,esc)}</div></div>`;
    }).join('');
    for (const strip of paper.querySelectorAll('[data-row]')) {
      const i = Number(strip.dataset.row);
      const input = strip.querySelector('.score-lyric');
      bindChordTrack(strip.querySelector('.score-track'), (symbol,offset) => {
        remember();
        line = i;
        const chord = {symbol};
        placeChord(chord,rows[i].text,offset,measure,rows[i].bold);
        if(sameChordAt(rows[i].chords,chord)){
          alert(`A cifra ${symbol} já existe neste ponto da frase.`);
          return;
        }
        chosen = rows[i].chords.push(chord)-1;
        display(); focusChord();
      });
      input.onblur = () => { lastRange = selectionInside(input); };
      input.onpaste = event => {
        event.preventDefault();
        document.execCommand('insertText',false,event.clipboardData.getData('text/plain').replace(/[\r\n]+/g,' '));
      };
      input.ondrop = event => event.preventDefault();
      input.onbeforeinput = event => {
        if (['insertParagraph','insertLineBreak'].includes(event.inputType)) event.preventDefault();
      };
      input.onfocus = () => {
        clearSelections();chosen=-1;line=i;copyScope={type:'lyric-line',line:i};
        paper.querySelectorAll('.group-selected').forEach(item=>item.classList.remove('group-selected'));
        paper.querySelectorAll('[data-select-group][aria-pressed="true"]').forEach(item=>item.setAttribute('aria-pressed','false'));
        paper.querySelectorAll('.score-chip[aria-pressed="true"]').forEach(item=>item.setAttribute('aria-pressed','false'));
        paper.querySelectorAll('.copy-selected').forEach(item=>item.classList.remove('copy-selected'));
        input.classList.add('copy-selected');syncControls();
      };
      input.oninput = () => {
        const before = rows[i];
        const next = {...before};
        readLyric(input,next);
        if (before.text !== next.text || JSON.stringify(before.bold) !== JSON.stringify(next.bold)) remember();
        rows[i] = next;
        strip.querySelectorAll('[data-note]').forEach((chip, j) => {
          chip.style.left = chordX(rows[i].chords[j], rows[i].text, measure,rows[i].bold) + 'px';
        });
      };
      input.onkeydown = event => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b') {
          event.preventDefault(); toggleBold(); return;
        }
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        paper.querySelector('[data-row="' + (i + 1) + '"] .score-lyric')?.focus();
      };
      strip.onclick = event => {
        const groupButton=event.target.closest('[data-select-group]');
        if(groupButton){selectRow(i,event.shiftKey);display();paper.querySelector(`[data-row="${i}"] [data-select-group]`)?.focus({preventScroll:true});return;}
        const chordButton=event.target.closest('[data-note]');
        if (!chordButton) return;
        selectChord(i,Number(chordButton.dataset.note),event.shiftKey);
        display();
        focusChord();
      };
      for (const button of strip.querySelectorAll('[data-note]')) {
        const j = Number(button.dataset.note);
        bindDrag(button, x => button.style.left = x+'px', x => {
          remember();
          line = i; chosen = j;clearSelections();selectedChords.set(i,new Set([j]));copyScope={type:'chords',line:i};
          placeChord(rows[i].chords[j], rows[i].text, x, measure,rows[i].bold);
          display(); focusChord();
        });
      }
    }
    syncControls();
  }
  function activeInput() {
    return paper.querySelector('[data-row="' + line + '"] .score-lyric');
  }
  function syncControls() {
    const row = rows[line];
    const chordEntries=selectedChordEntries();
    const oneChord=chordEntries.length===1?rows[chordEntries[0].row].chords[chordEntries[0].index]:row.chords[chosen];
    const selectedParts=[...selectedRows].map(index=>rows[index].part);
    get('[data-part]').value = selectedParts.length&&selectedParts.every(part=>part===selectedParts[0])?selectedParts[0]:row.part;
    get('[data-symbol]').value = oneChord?.symbol || '';
    for (const act of ['left','right','change']) get('[data-act='+act+']').disabled = chordEntries.length>1 || chosen < 0;
    get('[data-act=drop]').disabled = !chordEntries.length && chosen < 0;
    get('[data-act=paste]').disabled = !copied;
  }
  get('[data-part]').onchange = e => {
    remember();
    const targets=selectedRows.size?[...selectedRows]:[line];
    targets.forEach(index=>{rows[index].part=e.target.value;});
    display();
    get('[data-status]').textContent=targets.length>1?`${targets.length} conjuntos classificados como ${e.target.value||'sem parte'}.`:'';
  };
  get('[data-symbol]').onkeydown = event => {
    if(event.key!=='Enter'||event.isComposing)return;
    event.preventDefault();
    get(chosen>=0?'[data-act=change]':'[data-act=add]').click();
  };
  get('[data-symbol]').onblur = event => {
    const normalized=normalizeChordSymbol(event.target.value);
    if(normalized)event.target.value=normalized;
  };
  host.onclick = event => {
    const act = event.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    const row = rows[line];
    const symbolField = get('[data-symbol]');
    const symbol = normalizeChordSymbol(symbolField.value);
    symbolField.value = symbol;
    if ((act === 'add' || act === 'change') && !isChord(symbol)) {
      symbolField.setCustomValidity('Digite uma cifra, como Dm7 ou G/B.');
      symbolField.reportValidity(); symbolField.setCustomValidity(''); return;
    }
    const status = get('[data-status]');
    status.textContent = '';
    if (!['bold','copy','external'].includes(act)) remember();
    switch (act) {
      case 'bold': toggleBold(); return;
      case 'copy': {
        const targets=selectedRows.size?[...selectedRows].sort((a,b)=>a-b):[line];
        copied=targets.map(index=>structuredClone(rows[index]));
        status.textContent=targets.length>1?`${targets.length} conjuntos copiados.`:'Frase e cifras copiadas. Selecione onde colar.';
        break;
      }
      case 'insert': case 'paste':
        rows.splice(++line, 0, ...(act === 'paste' ? structuredClone(copied) : [{text:'', chords:[], part:row.part}]));
        chosen = -1; break;
      case 'remove':
        rows.splice(line,1);
        if (!rows.length) rows.push({text:'',chords:[],part:'Estrofe'});
        line = Math.min(line,rows.length-1); chosen = -1; break;
      case 'external': {
        const field = get('[data-external]');
        if (!field.value.trim()) { field.focus(); return; }
        remember();
        const inserted = unpackRows(parseScore(field.value, row.part));
        const replace = !row.text && !row.chords.length;
        if (!replace) line++;
        rows.splice(line,replace ? 1 : 0,...inserted);
        chosen = -1; field.value = ''; break;
      }
      case 'add': {
        const field = activeInput();
        const caret = selectionInside(field) || lastRange;
        let position = 0;
        if (caret && field.contains(caret.startContainer)) {
          const before = document.createRange();
          before.selectNodeContents(field);
          before.setEnd(caret.startContainer, caret.startOffset);
          position = before.toString().length;
        }
        const candidate={symbol,position};
        if(sameChordAt(row.chords,candidate)){
          alert(`A cifra ${symbol} já existe neste ponto da frase.`);
          return;
        }
        chosen = row.chords.push(candidate) - 1; break;
      }
      case 'change':
        if(sameChordAt(row.chords.filter((_,index)=>index!==chosen),{...row.chords[chosen],symbol})){
          alert(`A cifra ${symbol} já existe neste ponto da frase.`);
          return;
        }
        row.chords[chosen].symbol = symbol; break;
      case 'drop': {
        const entries=selectedChordEntries();
        if(entries.length){
          const byRow=new Map();
          entries.forEach(({row:rowIndex,index})=>{if(!byRow.has(rowIndex))byRow.set(rowIndex,[]);byRow.get(rowIndex).push(index);});
          for(const [rowIndex,indexes] of byRow)indexes.sort((a,b)=>b-a).forEach(index=>rows[rowIndex].chords.splice(index,1));
        }else row.chords.splice(chosen,1);
        clearSelections();chosen=-1;break;
      }
      case 'left': case 'right': {
        const chord = row.chords[chosen];
        const x = chordX(chord,row.text,measure,row.bold) + (act === 'left' ? -2 : 2);
        placeChord(chord,row.text,x,measure,row.bold); break;
      }
    }
    display();
    if (act === 'insert') activeInput().focus();
    else if (chosen >= 0) focusChord();
    else if (act === 'drop') get('[data-act=add]').focus();
  };
  display();
  if (focusLine !== undefined) activeInput().focus();
  return () => packRows(rows);
}
