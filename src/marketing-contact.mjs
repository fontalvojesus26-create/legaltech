// Only a complete international number creates an external link.
export function marketingWhatsAppUrl(phone){
 if(typeof phone!=='string'||!/^\+?[0-9 ()-]+$/.test(phone.trim()))return null;
 const number=phone.replace(/[ ()-]/g,'').replace(/^\+/,'');
 if(!/^[1-9][0-9]{10,14}$/.test(number))return null;
 return 'https://wa.me/'+number;
}
