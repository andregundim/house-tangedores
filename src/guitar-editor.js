const labels = ['E', 'A', 'D', 'G', 'B', 'e'];
const visibleFrets = [1,2,3,4,5,6];
const xAt = string => 57 + string * 36;
const yAt = fret => 64 + (fret - 0.5) * 48;
const neckBottom = 64 + visibleFrets.length * 48;
const markerY = neckBottom + 38;
const markerNames = { mute: 'não tocar', root: 'tônica', open: 'tocar' };

export function stringMarker(state, string) {
  return state.markers?.[string] || (state.frets[string] < 0 ? 'mute' : state.roots?.includes(string) ? 'root' : 'open');
}

export function fingerNumber(state, string) {
  const number = Number(state.fingers?.[string]);
  return number >= 1 && number <= 5 ? number : 1;
}

function ensureFingerNumbers(state) {
  if (!Array.isArray(state.fingers)) {
    state.fingers = labels.map((_, string) => Number(state.frets?.[string]) > 0 ? 1 : 0);
  }
}

function barreAt(state, string, fret) {
  return barreGroups(state).find(group =>
    group.fret === fret && string >= group.first && string <= group.last
  );
}

function removeBarre(state, barre) {
  state.barres = (state.barres || []).filter(group =>
    !(Number(group.fret) === barre.fret && Number(group.first) === barre.first && Number(group.last) === barre.last)
  );
  ensureFingerNumbers(state);
  for (let index=barre.first; index<=barre.last; index++) {
    if (Number(state.frets[index]) === barre.fret) {
      state.frets[index] = 0;
      state.fingers[index] = 0;
    }
  }
}

export function togglePosition(state, string, fret) {
  const existingBarre = barreAt(state, string, fret);
  if (existingBarre) {
    removeBarre(state, existingBarre);
    return;
  }
  ensureFingerNumbers(state);
  // 0 é corda solta; as casas começam em 1.
  if (Number(state.frets[string]) === fret) {
    state.fingers[string] = fingerNumber(state, string) % 5 + 1;
    return;
  }
  state.frets[string] = fret;
  state.fingers[string] = 1;
  if (state.frets[string] > 0 && state.markers?.[string] === 'mute') {
    state.markers[string] = 'open';
  }
  state.barres ||= [];
  for (const group of barreGroups(state.frets)) {
    const overlapping = state.barres.find(barre =>
      Number(barre.fret) === group.fret &&
      Number(barre.last) >= group.first - 1 &&
      Number(barre.first) <= group.last + 1
    );
    if (overlapping) {
      overlapping.first = Math.min(Number(overlapping.first), group.first);
      overlapping.last = Math.max(Number(overlapping.last), group.last);
    } else {
      state.barres.push({fret:group.fret, first:group.first, last:group.last});
    }
  }
}

export function removePosition(state, string, fret) {
  const existingBarre = barreAt(state, string, fret);
  if (existingBarre) {
    removeBarre(state, existingBarre);
    return true;
  }
  if (Number(state.frets?.[string]) !== fret) return false;
  ensureFingerNumbers(state);
  const underlyingBarre = (state.barres || []).find(group =>
    string >= Number(group.first) && string <= Number(group.last) && Number(group.fret) !== fret
  );
  state.frets[string] = underlyingBarre ? Number(underlyingBarre.fret) : 0;
  state.fingers[string] = 0;
  return true;
}

export function cycleMarker(state, string) {
  const markers = labels.map((_, i) => stringMarker(state, i));
  markers[string] = {mute:'root', root:'open', open:'mute'}[markers[string]];
  state.markers = markers;
  state.roots = markers.flatMap((marker, i) => marker === 'root' ? [i] : []);
  // O marcador não altera a posição do dedo: ○ também pode ser corda pressionada.
}

function markerShape(marker, x) {
  if (marker === 'mute') return `<path d="M ${x-8} ${markerY-8} l 16 16 M ${x+8} ${markerY-8} l -16 16" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`;
  return `<circle cx="${x}" cy="${markerY}" r="8" fill="${marker === 'root' ? '#fff' : 'none'}" stroke="#fff" stroke-width="4"/>`;
}

export function barreGroups(stateOrFrets, minimum = 4) {
  const state = Array.isArray(stateOrFrets) ? {frets:stateOrFrets} : stateOrFrets;
  const frets = state?.frets || [];
  const explicit = (state?.barres || []).flatMap(group => {
    const fret=Number(group.fret), first=Number(group.first), last=Number(group.last);
    if (fret<1 || fret>6 || first<0 || last>5 || first>=last) return [];
    return [{fret, first, last, strings:Array.from({length:last-first+1},(_,index)=>first+index)}];
  });
  const inferred = visibleFrets.flatMap(fret => {
    const strings = frets.flatMap((value, string) => Number(value) === fret ? [string] : []);
    return strings.length >= minimum
      ? [{fret, strings, first:strings[0], last:strings.at(-1)}]
      : [];
  });
  return [...explicit, ...inferred.filter(group => !explicit.some(barre =>
    barre.fret === group.fret && barre.first === group.first && barre.last === group.last
  ))];
}

export function renderGuitarEditor(state, interactive=true) {
  const barres = barreGroups(state);
  const barred = new Set(barres.flatMap(group => group.strings.map(string => `${group.fret}:${string}`)));
  const cells = labels.flatMap((label, string) => visibleFrets.map(fret => {
    const x = xAt(string), y = yAt(fret), hasBall = Number(state.frets[string]) === fret && !barred.has(`${fret}:${string}`), selected = hasBall || barred.has(`${fret}:${string}`);
    const number = fingerNumber(state,string);
    const attributes=interactive
      ? `role="button" tabindex="0" aria-label="Corda ${label}, ${fret}ª casa${hasBall ? `, dedo ${number}` : ''}" aria-pressed="${selected}" data-guitar-string="${string}" data-guitar-fret="${fret}"`
      : 'aria-hidden="true"';
    return `<g ${attributes} class="guitar-target">
      <rect x="${x-18}" y="${y-24}" width="36" height="48" fill="transparent"/>
      ${hasBall ? `<circle cx="${x}" cy="${y}" r="12" fill="#fff" pointer-events="none"/><text x="${x}" y="${y}" class="guitar-finger-number" pointer-events="none">${number}</text>` : ''}
    </g>`;
  })).join('');
  return `<svg class="guitar-editor-svg" viewBox="0 0 294 416" role="group" aria-label="Editor de violão: seis casas e seis cordas">
    <rect width="294" height="416" rx="12" fill="#1b1b1b"/>
    ${labels.map((label,i) => `<text x="${xAt(i)}" y="31" class="guitar-string-label">${label}</text>`).join('')}
    ${visibleFrets.map(fret => `<text x="32" y="${yAt(fret)}" class="guitar-house-label">${fret}</text>`).join('')}
    ${visibleFrets.slice(0,-1).map(fret => `<line x1="57" x2="237" y1="${64+fret*48}" y2="${64+fret*48}" stroke="#555" stroke-width="2"/>`).join('')}
    ${labels.map((_,i) => `<line x1="${xAt(i)}" x2="${xAt(i)}" y1="64" y2="${neckBottom}" stroke="#929292" stroke-width="4"/>`).join('')}
    <path d="M 57 64 Q 57 59 62 59 H 232 Q 237 59 237 64" fill="none" stroke="#929292" stroke-width="10" stroke-linejoin="round" aria-label="Pestana"/>
    ${cells}
    ${barres.map(group => {
      const firstX=xAt(group.first), lastX=xAt(group.last), y=yAt(group.fret);
      return `<rect x="${firstX-12}" y="${y-8}" width="${lastX-firstX+24}" height="16" rx="8" fill="#fff" pointer-events="none" class="guitar-barre" aria-label="Pestana na ${group.fret}ª casa"/>`;
    }).join('')}
    ${labels.map((label,i) => { const marker = stringMarker(state,i); const attributes=interactive ? `role="button" tabindex="0" data-guitar-marker="${i}" aria-label="Corda ${label}: ${markerNames[marker]}. Clique para alternar."` : 'aria-hidden="true"'; return `<g ${attributes} class="guitar-target"><rect x="${xAt(i)-18}" y="${markerY-20}" width="36" height="40" fill="transparent"/>${markerShape(marker,xAt(i))}</g>`; }).join('')}
  </svg>`;
}

export function bindGuitarEditor(host, state) {
  const paint = () => { host.innerHTML = renderGuitarEditor(state); };
  const activate = target => {
    const button = target.closest('[data-guitar-string], [data-guitar-marker]');
    if (!button) return;
    const selector = button.hasAttribute('data-guitar-marker')
      ? `[data-guitar-marker="${button.dataset.guitarMarker}"]`
      : `[data-guitar-string="${button.dataset.guitarString}"][data-guitar-fret="${button.dataset.guitarFret}"]`;
    if (button.hasAttribute('data-guitar-marker')) cycleMarker(state, Number(button.dataset.guitarMarker));
    else togglePosition(state, Number(button.dataset.guitarString), Number(button.dataset.guitarFret));
    paint();
    host.querySelector(selector)?.focus({preventScroll:true});
  };
  host.onclick = event => activate(event.target);
  host.oncontextmenu = event => {
    const button = event.target.closest('[data-guitar-string][data-guitar-fret]');
    if (!button) return;
    const removed = removePosition(state, Number(button.dataset.guitarString), Number(button.dataset.guitarFret));
    if (!removed) return;
    event.preventDefault();
    const selector = `[data-guitar-string="${button.dataset.guitarString}"][data-guitar-fret="${button.dataset.guitarFret}"]`;
    paint();
    host.querySelector(selector)?.focus({preventScroll:true});
  };
  host.onkeydown = event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault(); activate(event.target);
  };
}
