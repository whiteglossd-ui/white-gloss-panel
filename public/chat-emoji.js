// Both message composers insert native Unicode at the user's current selection.
const choices=[
  ['🙂','Lächeln'],['😀','Freuen'],['😂','Lachen'],['😉','Zwinkern'],
  ['😍','Herzaugen'],['😎','Sonnenbrille'],['👍','Daumen hoch'],['🙏','Danke'],
  ['❤️','Herz'],['🎉','Feiern'],['✅','Bestätigt'],['🚗','Auto']
];

export function mountEmojiPicker(container,textarea){
  if(!container||!textarea)return;
  const disabled=textarea.disabled||textarea.readOnly;
  if(container.firstElementChild){
    container.querySelector('.chat-emoji-toggle').disabled=disabled;
    if(disabled){
      container.querySelector('.chat-emoji-options').hidden=true;
      container.querySelector('.chat-emoji-toggle').setAttribute('aria-expanded','false');
    }
    return;
  }
  const doc=container.ownerDocument,button=doc.createElement('button'),options=doc.createElement('span');
  button.type='button';button.className='chat-emoji-toggle';button.disabled=disabled;
  button.setAttribute('aria-label','Emoji auswählen');button.title='Emoji auswählen';button.setAttribute('aria-expanded','false');
  button.innerHTML='<svg class="chat-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 14.5c2 3 6 3 8 0M9 9h.01M15 9h.01"/></svg>';
  options.className='chat-emoji-options';options.hidden=true;options.setAttribute('role','group');options.setAttribute('aria-label','Emojis');
  const close=()=>{options.hidden=true;button.setAttribute('aria-expanded','false');};
  for(const [emoji,label] of choices){
    const choice=doc.createElement('button');
    choice.type='button';choice.textContent=emoji;choice.setAttribute('aria-label',label);choice.title=label;
    choice.addEventListener('click',()=>{
      close();textarea.focus();
      if(textarea.disabled||textarea.readOnly)return;
      const start=textarea.selectionStart,end=textarea.selectionEnd;
      const size=textarea.value.length-(end-start)+emoji.length;
      if(textarea.maxLength>=0&&size>textarea.maxLength)return;
      textarea.setRangeText(emoji,start,end,'end');
      textarea.dispatchEvent(new doc.defaultView.Event('input',{bubbles:true}));
    });
    options.append(choice);
  }
  container.append(button,options);
  button.addEventListener('click',()=>{
    if(!options.hidden){close();return;}
    if(textarea.disabled||textarea.readOnly)return;
    options.hidden=false;button.setAttribute('aria-expanded','true');options.firstElementChild.focus({preventScroll:true});
  });
  container.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!options.hidden){event.preventDefault();event.stopPropagation();close();button.focus();}
  });
  container.addEventListener('focusout',event=>{if(event.relatedTarget&&!container.contains(event.relatedTarget))close();});
}
