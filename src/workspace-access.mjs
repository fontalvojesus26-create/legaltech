// Presentation guard only. Database RLS independently authorizes every request.
export function canOpenWorkspaceView(staff,access,view){
 if(!staff?.active||['sync','roadmap'].includes(view))return false;
 if(['review-queue','operations','quality','team-access','access','accounts'].includes(view))return access?.is_admin===true;
 if(staff.role==='cliente')return view==='chat';
 if(view==='marketing')return access?.marketing===true;
 if(staff.role==='marketing')return false;
 if(!['abogado','auxiliar','secretaria'].includes(staff.role))return false;
 if(view==='team')return staff.role==='abogado';
 return ['overview','alerts','cases','agenda','office','times','tasks','terms','events','document-flow','documents','import','library','assistant','writing','chat'].includes(view);
}
