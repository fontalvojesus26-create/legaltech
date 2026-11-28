import test from 'node:test';
import assert from 'node:assert/strict';
import {marketingWhatsAppUrl}from '../src/marketing-contact.mjs';
test('WhatsApp usa únicamente el teléfono internacional sin texto del caso',()=>{
 assert.equal(marketingWhatsAppUrl('+57 (300) 123-4567'),'https://wa.me/573001234567');
 assert.equal(marketingWhatsAppUrl('573001234567'),'https://wa.me/573001234567');
 for(const value of ['3001234567','000000000000','+57 300 x1234567','javascript:alert(1)','https://ejemplo.com',null,'573001234567?text=reservado'])assert.equal(marketingWhatsAppUrl(value),null);
});
