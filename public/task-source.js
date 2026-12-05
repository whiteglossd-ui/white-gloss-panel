const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export function taskSourcePath(task){
  if(uuid.test(task.whatsappMessageId))return '/#whatsapp-message='+task.whatsappMessageId;
  if(uuid.test(task.messageId))return '/#mail='+task.messageId;
  return '';
}
export function displayedMessage(doc){
  const mail=doc.querySelector('.cc-reader [data-mail-source]')?.dataset.mailSource;
  if(uuid.test(mail))return {messageId:mail};
  const chat=doc.querySelector('#whatsapp-root .wa-chat');
  const id=chat?.querySelector('[data-wa-selected]')?.dataset.waMessage??Array.from(chat?.querySelectorAll('[data-wa-direction="incoming"]')??[]).at(-1)?.dataset.waMessage;
  return uuid.test(id)?{whatsappMessageId:id}:{};
}
