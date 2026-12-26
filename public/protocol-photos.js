// PDF-Vorschau als JPEG. Nötig für WebP und große Bilder, das Original bleibt unverändert gespeichert.
export async function protocolPreview(file,upload){
  const bitmap=await createImageBitmap(file);
  try{
    const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const preview=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.88));if(!preview)throw Error('PDF-Fotovorschau konnte nicht erstellt werden. Das Original wurde geschützt gespeichert.');
    return await upload(new File([preview],'Protokollvorschau.jpg',{type:'image/jpeg'}));
  }finally{bitmap.close();}
}
export const needsPreview=file=>file.type==='image/webp'||file.size>500000;
// Jede gewählte Datei wird nur einmal hochgeladen, auch wenn „Anzeigen & unterschreiben“ mehrmals gedrückt wird.
const hochgeladen=new WeakMap();
export async function prepareProtocolPhotos(files,upload){
  if(files.length>20)throw Error('Höchstens 20 Zustandsfotos pro Protokoll.');
  const photos=[],photoPreviews={};
  for(const file of files){
    let stand=hochgeladen.get(file);if(!stand)hochgeladen.set(file,stand={});
    stand.photo??=await upload(file);photos.push(stand.photo);
    if(needsPreview(file)){stand.preview??=await protocolPreview(file,upload);photoPreviews[stand.photo]=stand.preview;}
  }
  return {photos,photoPreviews};
}
/** Fotos, die schon beim Auftrag liegen: Das Original wird nur verknüpft, bei Bedarf kommt eine PDF-Vorschau dazu. */
export async function linkedPhotoPreviews(items,upload){
  const photoPreviews={};
  for(const {id,url} of items){
    const response=await fetch(url,{credentials:'same-origin'});if(!response.ok)throw Error('Ein ausgewähltes Panel-Foto ist nicht mehr abrufbar. Bitte neu auswählen.');
    const blob=await response.blob();if(needsPreview(blob))photoPreviews[id]=await protocolPreview(blob,upload);
  }
  return photoPreviews;
}

// Neue Fotos je Formular sammeln. Das Handy ersetzt im Auswahlfeld bei jeder Aufnahme die vorige, hier geht keine verloren.
const sammlung=new WeakMap();
export const newPhotos=form=>sammlung.get(form)??[];
/** Kleines Bild auf einer Zeichenfläche: Die Sicherheitsregeln des Panels erlauben keine blob:-Adressen. */
async function thumbnail(file,canvas){
  const bitmap=await createImageBitmap(file);
  try{const scale=Math.min(1,320/Math.max(bitmap.width,bitmap.height));canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);}finally{bitmap.close();}
}
export function mountPhotoCollection(form,changed=()=>{}){
  const box=form.querySelector('[data-new-photos]'),files=[];sammlung.set(form,files);
  const tile=file=>{
    const doc=form.ownerDocument,figure=doc.createElement('figure'),canvas=doc.createElement('canvas'),name=doc.createElement('figcaption'),remove=doc.createElement('button');
    figure.className='keep-photo';canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Neues Foto '+(file.name??''));
    name.textContent=file.name??'Neues Foto';remove.type='button';remove.className='smallbtn';remove.textContent='Entfernen';remove.setAttribute('aria-label','Foto entfernen: '+(file.name??'Neues Foto'));
    remove.addEventListener('click',()=>{const index=files.indexOf(file);if(index>=0)files.splice(index,1);figure.remove();changed();});
    figure.append(canvas,name,remove);box?.append(figure);
    thumbnail(file,canvas).then(()=>{name.hidden=true;}).catch(()=>{canvas.remove();});
  };
  const add=list=>{for(const file of list){files.push(file);tile(file);}changed();};
  form.addEventListener('change',event=>{if(!event.target.matches?.('[data-photo-input]'))return;const chosen=[...event.target.files];event.target.value='';if(chosen.length)add(chosen);});
  return {add,count:()=>files.length};
}
