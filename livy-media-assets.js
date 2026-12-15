/* LIVY Media Desk — authorised distribution assets only.
   Public Apple catalogue metadata does not supply downloadable full recordings.
   Audio, artwork, and credentials never leave this browser through this module. */
(()=>{
'use strict';
const AUDIO_EXT=/\.(mp3|wav|flac|m4a|aif|aiff)$/i;
const IMAGE_EXT=/\.(png|jpe?g|webp)$/i;
const MAX_AUDIO_BYTES=700*1024*1024;
const MAX_IMAGE_BYTES=75*1024*1024;
const q=(root,selector)=>root.querySelector(selector);
const html=text=>String(text||'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const fileName=text=>String(text||'untitled').normalize('NFKD').replace(/[\u0300-\u036f]/g,'')
  .replace(/[<>:"/\\|?*\x00-\x1f]+/g,'-').replace(/\s+/g,' ').trim().slice(0,115)||'untitled';
function authorizedUrl(value){
  let url;
  try{url=new URL(String(value||'').trim());}catch{return '';}
  if(url.protocol!=='https:')return '';
  const host=url.hostname.toLowerCase();
  if(!host||host==='localhost'||host.endsWith('.localhost')||
    host==='127.0.0.1'||host==='0.0.0.0'||host==='[::1]')return '';
  // Do not present public streaming/preview URLs as downloadable masters.
  if(host==='spotify.com'||host.endsWith('.spotify.com')||
     host==='apple.com'||host.endsWith('.apple.com')||
     host==='itunes.com'||host.endsWith('.itunes.com')||
     host==='mzstatic.com'||host.endsWith('.mzstatic.com'))return '';
  return url.href;
}
function validAudio(file){
  return Boolean(file&&AUDIO_EXT.test(file.name||'')&&
    file.size>0&&file.size<=MAX_AUDIO_BYTES);
}
function validImage(file){
  return Boolean(file&&IMAGE_EXT.test(file.name||'')&&
    file.size>0&&file.size<=MAX_IMAGE_BYTES);
}
function offerFile(file,name){
  const objectURL=URL.createObjectURL(file);
  const anchor=document.createElement('a');
  anchor.href=objectURL;
  anchor.download=name;
  anchor.style.display='none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Allow download/navigation to start before releasing the object URL.
  setTimeout(()=>URL.revokeObjectURL(objectURL),30000);
}
function renderDialog(item){
  const title=html(item.title||item.album||'Untitled');
  const artist=html(item.artist||'Unknown artist');
  const album=html(item.album||'');
  return '<div class="livy-media-head"><div><small>LIVY · AUTHORISED MEDIA ASSETS</small>'+
    '<h2>'+title+'</h2><p>'+artist+(album?' · '+album:'')+'</p></div>'+
    '<button type="button" data-close-media aria-label="Close media desk">✕</button></div>'+
    '<p class="muted">Apple Music provides catalogue information and streaming previews, not downloadable full-length audio masters. Use original files or secure download links supplied by the artist, label or distributor.</p>'+
    '<label class="livy-media-confirm"><input type="checkbox" id="livyLicensedConfirm">'+
    '<span>I have permission to download and use the supplied master and artwork.</span></label>'+
    '<div class="livy-media-layout">'+
    '<section class="livy-media-section"><h3>Audio master</h3>'+
    '<label>Select authorised MP3, WAV, FLAC, M4A or AIFF<input id="livyAudioFile" type="file" accept=".mp3,.wav,.flac,.m4a,.aif,.aiff,audio/*"></label>'+
    '<button id="livySaveAudio" type="button">Save audio to computer</button>'+
    '<label>Or paste an authorised delivery link<input id="livyMasterUrl" type="url" placeholder="https://your-distributor.example/download/..."></label>'+
    '<button id="livyOpenMaster" type="button">Open authorised download link</button>'+
    '<p class="muted">Apple Music audio and previews cannot be extracted by this feature.</p></section>'+
    '<section class="livy-media-section"><h3>Release cover · 3000 × 3000</h3>'+
    '<label>Select an authorised original cover<input id="livyCoverFile" type="file" accept=".png,.jpg,.jpeg,.webp,image/*"></label>'+
    '<small id="livyImageDimensions">Select a square original image, preferably 3000 pixels or larger.</small>'+
    '<label class="livy-media-confirm"><input id="livyAllowUpscale" type="checkbox">Allow enlargement of a lower-resolution original</label>'+
    '<button id="livySaveCover" type="button">Export 3000 × 3000 JPG</button>'+
    '<p class="muted">Export dimensions are exact; enlarging a smaller original cannot restore lost detail. Apple Music artwork displayed in Radar is for reference, not an authorised source file.</p></section></div>'+
    '<p id="livyMediaStatus" role="status" aria-live="polite"></p>';
}
function open(item){
  if(!item||(!item.title&&!item.album))return;
  let dialog=document.getElementById('livyMediaDialog');
  if(!dialog){
    dialog=document.createElement('dialog');
    dialog.id='livyMediaDialog';
    dialog.className='livy-media-dialog';
    document.body.append(dialog);
    dialog.addEventListener('click',event=>{
      if(event.target===dialog)dialog.close();
    });
  }
  dialog.innerHTML=renderDialog(item);
  const status=q(dialog,'#livyMediaStatus');
  const licensed=q(dialog,'#livyLicensedConfirm');
  const show=text=>{status.textContent=text;};
  const requireRights=()=>{
    if(licensed.checked)return true;
    show('Confirm that you have permission to use these assets first.');
    return false;
  };
  q(dialog,'[data-close-media]').onclick=()=>dialog.close();
  q(dialog,'#livySaveAudio').onclick=()=>{
    if(!requireRights())return;
    const file=q(dialog,'#livyAudioFile').files[0];
    if(!validAudio(file)){
      show('Select an authorised audio file (MP3, WAV, FLAC, M4A or AIFF; maximum 700 MB).');
      return;
    }
    const ext=file.name.split('.').pop().toLowerCase();
    const destination=fileName((item.artist||'Artist')+' - '+(item.title||item.album)) + '.'+ext;
    offerFile(file,destination);
    show('Authorised audio file prepared for your device downloads. No audio was sent to LIVY servers.');
  };
  q(dialog,'#livyOpenMaster').onclick=()=>{
    if(!requireRights())return;
    const url=authorizedUrl(q(dialog,'#livyMasterUrl').value);
    if(!url){
      show('Enter an HTTPS source link supplied by an authorised master owner or distributor. Apple/Spotify streaming links are not download sources.');
      return;
    }
    const anchor=document.createElement('a');
    anchor.href=url;
    anchor.rel='noopener noreferrer';
    anchor.target='_blank';
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    show('The authorised delivery page was opened. Download availability depends on that provider.');
  };
  q(dialog,'#livyCoverFile').onchange=async()=>{
    const file=q(dialog,'#livyCoverFile').files[0];
    const info=q(dialog,'#livyImageDimensions');
    if(!validImage(file)){info.textContent='Select a JPG, PNG or WebP image under 75 MB.';return;}
    const url=URL.createObjectURL(file);
    const image=new Image();
    try{
      await new Promise((resolve,reject)=>{
        image.onload=resolve;image.onerror=()=>reject(Error('This image could not be opened.'));
        image.src=url;
      });
      info.textContent='Original dimensions: '+image.naturalWidth+' × '+image.naturalHeight+
        (Math.min(image.naturalWidth,image.naturalHeight)<3000?' · enlargement may reduce quality.':' · suitable for 3000 × 3000 export.');
    }catch(error){info.textContent=error.message;}
    finally{URL.revokeObjectURL(url);}
  };
  q(dialog,'#livySaveCover').onclick=async()=>{
    if(!requireRights())return;
    const file=q(dialog,'#livyCoverFile').files[0];
    if(!validImage(file)){show('Choose an authorised JPG, PNG or WebP cover image under 75 MB.');return;}
    const url=URL.createObjectURL(file);
    const image=new Image();
    try{
      await new Promise((resolve,reject)=>{
        image.onload=resolve;image.onerror=()=>reject(Error('The selected artwork could not be decoded.'));
        image.src=url;
      });
      if(image.naturalWidth!==image.naturalHeight){
        show('The original cover is not square. Supply a square cover to avoid cropping the artwork.');
        return;
      }
      if(image.naturalWidth<3000&&!q(dialog,'#livyAllowUpscale').checked){
        show('Original is '+image.naturalWidth+' × '+image.naturalHeight+
          '. Choose a higher-resolution original or explicitly allow enlargement.');
        return;
      }
      const canvas=document.createElement('canvas');
      canvas.width=3000;canvas.height=3000;
      const context=canvas.getContext('2d');
      if(!context)throw Error('Canvas is unavailable on this device.');
      context.imageSmoothingEnabled=true;
      context.imageSmoothingQuality='high';
      context.drawImage(image,0,0,3000,3000);
      const blob=await new Promise((resolve,reject)=>canvas.toBlob(
        result=>result?resolve(result):reject(Error('Could not encode the 3000 × 3000 cover.')),
        'image/jpeg',0.95));
      offerFile(blob,fileName((item.artist||'Artist')+' - '+(item.album||item.title))+' - cover 3000x3000.jpg');
      show('3000 × 3000 artwork exported locally. Confirm that its original resolution and rights meet distribution requirements.');
      canvas.width=0;canvas.height=0;
    }catch(error){show('Cover export failed: '+error.message);}
    finally{URL.revokeObjectURL(url);}
  };
  dialog.showModal();
}
window.LivyMediaAssets={open,authorizedUrl,validAudio,validImage,fileName};
})();
