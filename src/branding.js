let config={};
const choices=[['logo','Logotipo do cabeçalho'],['access-logo','Logotipo de login e aprovação'],['icon','Ícone do app e navegador']];
export function applyBranding(isAdmin=false){
  const replace=(selector,url)=>{
    const container=document.querySelector(selector);
    if(!container||!url)return;
    container.replaceChildren();
    const img=document.createElement('img');img.src=url;img.alt='HOUSE Tangedores';img.draggable=false;
    img.className='custom-brand-image';container.append(img);container.classList.add('custom-brand-container');
  };
  replace('#brand-home .brand-mark',config.logo);
  replace('.access-gate-card .gate-brand',config['access-logo']);
  if(config.icon)for(const link of document.querySelectorAll('link[rel="icon"],link[rel="apple-touch-icon"]'))link.href=config.icon;
  const menu=document.querySelector('[data-nav-group="admin"] + .nav-submenu');
  if(isAdmin&&menu&&!menu.querySelector('[data-branding-open]')){
    const button=document.createElement('button');button.type='button';button.dataset.brandingOpen='';button.textContent='Identidade visual';button.onclick=openBranding;menu.append(button);
  }
}
export async function loadBranding(isAdmin){
  try{const response=await fetch('/api/branding/config');if(response.ok){config=await response.json();applyBranding(isAdmin());}}catch{}
}
function openBranding(){
  const dialog=document.createElement('dialog');dialog.className='dialog account-dialog branding-dialog';
  dialog.innerHTML='<div class="dialog-head"><h2>Identidade visual</h2><button type="button" class="icon-button" aria-label="Fechar">×</button></div><p>Escolha imagens independentes para cada área. Use uma versão escura para as telas brancas de login e aprovação.</p>';
  for(const [kind,title] of choices){
    const form=document.createElement('form');form.className='branding-form';
    form.innerHTML='<h3>'+title+'</h3><div class="branding-preview '+(kind==='access-logo'?'light':'')+'"><img alt="Prévia do logotipo"></div><label>Escolher imagem<input type="file" accept="image/png,image/jpeg,image/webp" required></label><p role="status"></p><button class="primary-button" type="submit">Alterar '+(kind==='icon'?'ícone':'logotipo')+'</button>';
    const preview=form.querySelector('img'),status=form.querySelector('[role="status"]'),button=form.querySelector('button');
    preview.src=config[kind]||(kind==='icon'?'/brand/house-icon-512.png':kind==='logo'?'/brand/house-logo-white.svg':'/brand/house-logo-dark.svg');
    let prepared=null,selection=0;
    form.querySelector('input').onchange=async event=>{
      prepared=null;const ticket=++selection,file=event.target.files[0];if(!file)return;
      if(file.size>5*1024*1024){status.textContent='Escolha uma imagem de até 5 MB.';return;}
      button.disabled=true;
      try{
        const bitmap=await createImageBitmap(file),scale=Math.min(1,1600/bitmap.width,1600/bitmap.height),canvas=document.createElement('canvas');
        canvas.width=kind==='icon'?512:Math.max(1,Math.round(bitmap.width*scale));canvas.height=kind==='icon'?512:Math.max(1,Math.round(bitmap.height*scale));
        const ratio=Math.min(canvas.width/bitmap.width,canvas.height/bitmap.height),w=bitmap.width*ratio,h=bitmap.height*ratio;
        canvas.getContext('2d').drawImage(bitmap,(canvas.width-w)/2,(canvas.height-h)/2,w,h);bitmap.close();
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
        if(ticket!==selection)return;
        if(!blob||blob.size>3*1024*1024)throw new Error('A imagem ficou muito grande. Escolha uma versão menor.');
        prepared=blob;preview.src=canvas.toDataURL('image/png');status.textContent='Prévia pronta. Clique em Alterar para aplicar.';
      }catch(error){if(ticket===selection)status.textContent=error.message||'Não foi possível abrir a imagem.';}
      finally{if(ticket===selection)button.disabled=false;}
    };
    form.onsubmit=async event=>{
      event.preventDefault();if(!prepared){status.textContent='Escolha uma imagem e aguarde a prévia.';return;}
      button.disabled=true;
      try{
        const body=new FormData();body.append('image',prepared,'imagem.png');
        const response=await fetch('/api/admin/branding/'+kind,{method:'POST',body}),result=await response.json();
        if(!response.ok)throw new Error(result.error||'Não foi possível alterar a imagem.');
        config=result;applyBranding(true);prepared=null;form.querySelector('input').value='';
        status.textContent='Imagem salva e aplicada.'+(kind==='icon'?' Atalhos já instalados podem precisar ser adicionados novamente.':'');
      }catch(error){status.textContent=error.message;}finally{button.disabled=false;}
    };
    dialog.append(form);
  }
  const close=document.createElement('button');close.className='secondary-button';close.textContent='Fechar janela';close.onclick=()=>dialog.close();dialog.append(close);
  dialog.querySelector('.icon-button').onclick=()=>dialog.close();
  const outside=event=>{const r=dialog.getBoundingClientRect();return event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom;};
  let startedOutside=false;dialog.onpointerdown=event=>{startedOutside=event.target===dialog&&outside(event);};
  dialog.onclick=event=>{if(startedOutside&&event.target===dialog&&outside(event))dialog.close();startedOutside=false;};
  dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
}
