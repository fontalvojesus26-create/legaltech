import {CPACA_APPEAL_BASIS,CPACA_APPEAL_MODE,CPACA_APPEAL_RULE,CPACA_BASIS,CPACA_RULE,TERM_CALENDAR,TERM_RULE} from '../../../src/term-calendar.mjs';

const comunes={
 calendar_version:TERM_CALENDAR,court:'Despacho ficticio de ensayo',calendar_note:'Sin cierres extraordinarios en este ejemplo sintético',
 confirm_scope:true,confirm_calendar:true,closures:[]
};
// The expected lists are hand-enumerated; do not generate them with the term engine.
export const manualTermControls=[
 {id:'CGP-01',specialty:'otro',params:{...comunes,rule_version:TERM_RULE,days:3,base_on:'2026-04-30',
   title:'Reposición escrita contra auto ficticio',basis:'CGP, artículos 118 y 318.',
   trigger_note:'Notificación por estado ficticia del jueves 30 de abril.'},
  counted:['2026-05-04','2026-05-05','2026-05-06'],holidays:['2026-05-01']},
 {id:'CGP-02',specialty:'otro',params:{...comunes,rule_version:TERM_RULE,days:3,base_on:'2026-07-10',
   title:'Reposición ficticia que cruza el festivo nuevo',basis:'CGP, artículos 118 y 318.',
   trigger_note:'Notificación por estado ficticia del viernes 10 de julio.'},
  counted:['2026-07-14','2026-07-15','2026-07-16'],holidays:['2026-07-13']},
 {id:'CPACA-01',specialty:'administrativo',params:{...comunes,rule_version:CPACA_RULE,days:30,
   first_day:'2026-07-14',notification_mode:'art199_electronica',basis:CPACA_BASIS,title:'Traslado de demanda ficticia',
   trigger_note:'Común: envío válido el 8 de julio; días de espera 9 y 10; primer día hábil 14.'},
  counted:[
   '2026-07-14','2026-07-15','2026-07-16','2026-07-17',
   '2026-07-21','2026-07-22','2026-07-23','2026-07-24',
   '2026-07-27','2026-07-28','2026-07-29','2026-07-30','2026-07-31',
   '2026-08-03','2026-08-04','2026-08-05','2026-08-06',
   '2026-08-10','2026-08-11','2026-08-12','2026-08-13','2026-08-14',
   '2026-08-18','2026-08-19','2026-08-20','2026-08-21',
   '2026-08-24','2026-08-25','2026-08-26','2026-08-27'],
  holidays:['2026-07-20','2026-08-07','2026-08-17']},
 {id:'CPACA-02',specialty:'administrativo',params:{...comunes,rule_version:CPACA_APPEAL_RULE,days:10,
   first_day:'2026-07-14',notification_mode:CPACA_APPEAL_MODE,basis:CPACA_APPEAL_BASIS,title:'Apelación de sentencia ficticia escrita',
   trigger_note:'Envío válido de sentencia el 8; notificación surtida el 10; primer día hábil 14.'},
  counted:['2026-07-14','2026-07-15','2026-07-16','2026-07-17','2026-07-21','2026-07-22','2026-07-23','2026-07-24','2026-07-27','2026-07-28'],
  holidays:['2026-07-20']}
];
