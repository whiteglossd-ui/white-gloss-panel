import {busyIntervals} from './calendar-busy.mjs';
import {group,string,day,integer} from './shared.mjs';
import {berlinISO,need} from '../../../src/domain.mjs';
import {packages,extras,catalogPrice,catalogQuote} from '../../../src/catalog.mjs';
import {invoiceTaxBreakdown} from '../../../src/order-billing.mjs';
import {readServicePrices,settings} from '../../../src/worker.mjs';
const skill=group('sales_leads');
export const sales=[
  skill('search_customers_and_orders','read',{query:string(120)},async(env,{query},scope)=>{
    const {findCustomers}=await import('../../ki-assistent.mjs');
    return {customers:await findCustomers(env,query,scope)};
  }),
  skill('get_service_catalog','read',{},async env=>{
    const {prices}=await readServicePrices(env);
    return {items:[...packages,...extras].map(item=>({id:item.id,name:item.name,amountCents:catalogPrice(item,prices)}))};
  }),
  skill('create_lead_draft','write',{name:string(),address:string(600),object:string(),desiredDate:string(80),services:string(),email:string(),phone:string(80)},async(_env,input)=>({
    tool:'order.lead.create',input,summary:'Anfrage anlegen',details:Object.values(input)
  }),['name']),
  skill('calculate_quote_draft','read',{packageId:string(),classId:string(),vatBasisPoints:{type:'integer',enum:[0,700,1900]}},async(env,input)=>{
    const {prices,rules}=await readServicePrices(env);
    const quote=catalogQuote({...input,delivery:'Kunde bringt',extraIds:[]},prices,rules);
    const profile=await env.DB.prepare('SELECT vat_regime FROM accounting_profile WHERE id=1').first();
    const rate=input.vatBasisPoints??(profile?.vat_regime==='REGULAR'?1900:0);
    return {...quote,vatBasisPoints:rate,...invoiceTaxBreakdown([{amountCents:quote.totalCents,vatBasisPoints:rate}],0,rate)};
  },['packageId','classId']),
  skill('suggest_free_slots','read',{day,duration:integer(15,480)},async(env,input,synthetic)=>{
    const start=berlinISO(input.day+'T08:00'),end=berlinISO(input.day+'T18:00');
    need(new Date(start).toISOString().slice(0,10)===input.day,'Kalendertag ungültig.');
    const busy=await busyIntervals(env,synthetic,start,end);
    if(!synthetic){
      const config=await settings(env);
      if(config.calendarOAuth){
        need(config.calendarVerified&&config.calendarReadApproved&&config.calendarId,'Kalenderzugriff prüfen.',503);
        const result=await env.operations.validateAppointment(env,{appointment:{start,end}},{preview:true,intervals:busy});
        need(result==='clear','Kalender muss erneut verbunden werden.',503);
      }
    }
    const slots=[];
    for(let time=Math.max(Date.parse(start),Math.ceil(Date.now()/1800000)*1800000);time+input.duration*60000<=Date.parse(end);time+=1800000){
      const until=time+input.duration*60000;
      if(!busy.some(item=>Date.parse(item.start)<until&&Date.parse(item.end)>time))slots.push(new Date(time).toISOString());
    }
    return {day:input.day,duration:input.duration,slots};
  })
];
