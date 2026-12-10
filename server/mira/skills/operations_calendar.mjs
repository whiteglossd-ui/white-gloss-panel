import {group,id,string,day,integer,choice,agingOrders,orderContext} from './shared.mjs';
import {activeInvoices,orderBalance} from '../../../src/order-billing.mjs';
import {communicationOrder} from '../../communication-preferences.mjs';
import {previewMiraCalendar} from '../../ai/calendar.mjs';
const skill=group('operations_calendar');
export const operations=[
  skill('get_order_full_context','read',{orderId:id},async(env,{orderId},scope)=>{
    const order=await orderContext(env,orderId,scope);
    return {...communicationOrder(order),customer:order.source?.name,services:order.offer?.services??order.source?.services,object:order.source?.vehicle,version:order.version,
      desiredDate:order.source?.desiredDate,location:order.appointment?.location,scheduledEnd:order.appointment?.end,
      offer:order.offer?{amountCents:order.offer.totalCents,expires:order.offer.expiresAt}:null,
      billing:orderBalance(order),invoices:activeInvoices(order).map(i=>({number:i.number,amount:i.totalCents,status:i.status,dueDate:i.dueDate})),
      protocols:{intake:Boolean(order.intake),returned:Boolean(order.return)}};
  }),
  skill('update_order_status','write',{orderId:id,status:choice('In Arbeit','Erledigt'),reason:string()},async(env,input,scope)=>{
    const order=await orderContext(env,input.orderId,scope);
    return {tool:'order.setStatus',input:{...input,version:order.version},summary:order.wg+' · '+order.status+' → '+input.status,details:[input.reason]};
  }),
  skill('create_or_reschedule_appointment','write',{orderId:id,mode:choice('buchen','verschieben'),day,time:{type:'string',pattern:'^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'},duration:integer(15,480)},(env,p,scope)=>previewMiraCalendar(env,'Termin '+p.mode+': '+p.day+' '+p.time+', '+p.duration+' Minuten',p.orderId,scope)),
  skill('create_task_or_reminder','write',{title:string(200),due:day},async(_env,input)=>({tool:'task.draft.save',input,summary:'Aufgabe anlegen',details:[input.title,input.due]}),['title']),
  skill('list_stalled_orders','read',{days:integer(1,365)},async(env,p,scope)=>({orders:await agingOrders(env,scope,p.days)}))
];
