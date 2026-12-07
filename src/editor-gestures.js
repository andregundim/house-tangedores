import {isChord,normalizeChordSymbol} from './score.js';

export function isUndo(event) {
  return (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'z';
}

export function bindChordTrack(track, insert) {
  let taps = 0, time = 0, x = 0, y = 0;
  track.addEventListener('click', event => {
    if (event.target !== track) { taps = 0; return; }
    event.stopPropagation();
    const now = performance.now();
    if (now - time > 550 || Math.hypot(event.clientX-x,event.clientY-y) > 12) taps = 0;
    time = now; x = event.clientX; y = event.clientY;
    if (++taps !== 3) return;
    taps = 0;
    window.getSelection()?.removeAllRanges();
    const offset = Math.max(0,x-track.getBoundingClientRect().left);
    document.querySelector('.chord-entry-popover')?.remove();
    const box = document.createElement('div');
    box.className = 'chord-entry-popover';
    box.setAttribute('role','dialog');
    box.setAttribute('aria-label','Adicionar cifra');
    box.style.left = Math.max(0,Math.min(offset,track.clientWidth-156))+'px';
    box.style.top = '0';
    box.innerHTML = '<input class="chord-entry-input" aria-label="Nova cifra" placeholder="Ex. Dm7" maxlength="32"><button class="chord-entry-save" type="button" aria-label="Adicionar">✓</button><button class="chord-entry-cancel" type="button" aria-label="Cancelar">×</button>';
    track.append(box);
    const input = box.querySelector('input');
    function submit() {
      const symbol = normalizeChordSymbol(input.value);
      if (!isChord(symbol)) {
        input.setCustomValidity('Digite uma cifra, como Dm7 ou G/B.');
        input.reportValidity();
        return;
      }
      box.remove();
      insert(symbol,offset);
    }
    input.oninput = () => input.setCustomValidity('');
    box.onclick = e => e.stopPropagation();
    box.querySelector('.chord-entry-save').onclick = submit;
    box.querySelector('.chord-entry-cancel').onclick = () => box.remove();
    box.onkeydown = e => {
      e.stopPropagation();
      if (e.key === 'Escape' || (e.key === 'Enter' && e.target === input && !e.isComposing)) {
        e.preventDefault();
        if (e.key === 'Escape') box.remove(); else submit();
      }
    };
    input.focus();
  });
}
